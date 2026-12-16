"""Editing saved characters must never change media earlier outputs recorded."""
from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock


_APP = Path(__file__).resolve().parents[1] / "app"
if str(_APP) not in sys.path:
    sys.path.insert(0, str(_APP))

from services import character_library as library  # noqa: E402


class CharacterVersionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.cwd = os.getcwd()
        os.chdir(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(os.chdir, self.cwd)
        self.uploads = Path.cwd() / "uploads"
        self.uploads.mkdir()
        probe = mock.patch.object(library, "_probe_duration", return_value=3.0)
        probe.start()
        self.addCleanup(probe.stop)
        self.character = library.create_character(
            name="Blaine", visual_path=str(self.upload("portrait.png", b"first look")),
            visual_type="image", voice_path=str(self.upload("voice.wav", b"first voice")))

    def upload(self, name: str, data: bytes) -> Path:
        path = self.uploads / name
        path.write_bytes(data)
        return path

    def test_never_edited_character_reports_one_original_version(self):
        card = library.get_character(self.character["id"])
        self.assertEqual(card["version"]["id"], "original")
        self.assertEqual(card["version"]["label"], "Original")
        self.assertEqual([version["id"] for version in card["versions"]], ["original"])
        self.assertTrue(card["versions"][0]["primary"])
        self.assertEqual(card["visual"]["path"], card["versions"][0]["visual"]["path"])
        self.assertIn("/media/visual", card["visual"]["url"])
        self.assertIn("version=original", card["visual"]["url"])
        stored = json.loads((library._root() / "index.json").read_text())["characters"][0]
        self.assertNotIn("version", stored)

    def test_rename_keeps_identity_and_media(self):
        renamed = library.update_character_details(self.character["id"], name="  Blake   Stone ")
        self.assertEqual(renamed["id"], self.character["id"])
        self.assertEqual(renamed["name"], "Blake Stone")
        self.assertEqual(renamed["visual"]["path"], self.character["visual"]["path"])
        self.assertEqual(renamed["voice"]["path"], self.character["voice"]["path"])
        with self.assertRaisesRegex(ValueError, "name"):
            library.update_character_details(self.character["id"], name="   ")

    def test_replacing_the_look_keeps_the_earlier_file_and_voice(self):
        old_visual = Path(self.character["visual"]["path"])
        card = library.add_character_version(
            self.character["id"], visual_path=str(self.upload("new.png", b"second look")),
            visual_type="image", label="Short hair")
        self.assertEqual(card["version"]["label"], "Short hair")
        self.assertNotEqual(card["visual"]["path"], str(old_visual))
        self.assertEqual(Path(card["visual"]["path"]).read_bytes(), b"second look")
        self.assertEqual(old_visual.read_bytes(), b"first look")
        self.assertEqual(card["voice"]["path"], self.character["voice"]["path"])
        earlier = card["versions"][1]
        self.assertEqual((earlier["id"], earlier["label"], earlier["primary"]), ("original", "Original", False))
        self.assertEqual(earlier["visual"]["path"], str(old_visual))
        self.assertIn("version=original", earlier["visual"]["url"])
        self.assertEqual(library.get_character_media(self.character["id"], "visual", "original"), old_visual)
        self.assertEqual(library.get_character_media(self.character["id"], "visual"), Path(card["visual"]["path"]))

    def test_replace_voice_never_overwrites_a_same_named_file(self):
        old_voice = Path(self.character["voice"]["path"])
        card = library.attach_character_voice(self.character["id"], str(self.upload("other.wav", b"second voice")))
        self.assertEqual(old_voice.read_bytes(), b"first voice")
        self.assertEqual(Path(card["voice"]["path"]).read_bytes(), b"second voice")
        self.assertEqual(card["visual"]["path"], self.character["visual"]["path"])
        self.assertEqual(len(card["versions"]), 2)
        self.assertEqual(card["versions"][1]["voice"]["path"], str(old_voice))

    def test_first_voice_is_added_in_place(self):
        silent = library.create_character(
            name="Mime", visual_path=str(self.upload("mime.png", b"mime")), visual_type="image")
        card = library.attach_character_voice(silent["id"], str(self.upload("mime.wav", b"hello")))
        self.assertEqual(len(card["versions"]), 1)
        self.assertEqual(Path(card["voice"]["path"]).read_bytes(), b"hello")

    def test_extra_look_uses_the_primary_voice_until_promoted(self):
        card = library.add_character_version(
            self.character["id"], visual_path=str(self.upload("suit.png", b"suit")),
            visual_type="image", label="Wedding suit", notes="black tux", make_primary=False)
        self.assertEqual(card["version"]["id"], "original")
        look = card["versions"][1]
        self.assertEqual((look["label"], look["notes"], look["primary"]), ("Wedding suit", "black tux", False))
        self.assertTrue(look["voice_inherited"])
        self.assertEqual(look["voice"]["path"], self.character["voice"]["path"])
        self.assertEqual(library.get_character_media(self.character["id"], "voice", look["id"]),
                         Path(self.character["voice"]["path"]))

        promoted = library.make_character_version_primary(self.character["id"], look["id"])
        self.assertEqual(promoted["version"]["id"], look["id"])
        self.assertEqual(Path(promoted["visual"]["path"]).read_bytes(), b"suit")
        self.assertEqual(promoted["voice"]["path"], self.character["voice"]["path"])
        self.assertEqual(promoted["versions"][1]["id"], "original")
        self.assertFalse(promoted["versions"][1]["voice_inherited"])

        back = library.make_character_version_primary(self.character["id"], "original")
        self.assertEqual(back["visual"]["path"], self.character["visual"]["path"])
        self.assertEqual(sorted(version["id"] for version in back["versions"]), sorted(["original", look["id"]]))

    def test_labels_and_notes_change_without_touching_media(self):
        card = library.update_character_version(self.character["id"], "original", label="Teen", notes="braces")
        self.assertEqual((card["version"]["label"], card["version"]["notes"]), ("Teen", "braces"))
        self.assertEqual(card["visual"]["path"], self.character["visual"]["path"])
        with self.assertRaisesRegex(ValueError, "not found"):
            library.update_character_version(self.character["id"], "v00000000", label="x")
        with self.assertRaisesRegex(ValueError, "not found"):
            library.make_character_version_primary(self.character["id"], "../index")

    def test_failed_version_leaves_no_media_or_index_change(self):
        before = (library._root() / "index.json").read_text()
        files = set(library._character_directory(self.character["id"]).iterdir())
        with mock.patch.object(library, "_probe_duration", return_value=1.0):
            with self.assertRaisesRegex(ValueError, "two seconds"):
                library.add_character_version(self.character["id"], voice_path=str(self.upload("short.wav", b"x")))
        self.assertEqual((library._root() / "index.json").read_text(), before)
        self.assertEqual(set(library._character_directory(self.character["id"]).iterdir()), files)

    def test_version_requires_new_media_from_uploads(self):
        with self.assertRaisesRegex(ValueError, "new look or voice"):
            library.add_character_version(self.character["id"])
        outside = Path.cwd() / "outside.png"
        outside.write_bytes(b"x")
        with self.assertRaisesRegex(ValueError, "uploaded to Maestro"):
            library.add_character_version(self.character["id"], visual_path=str(outside), visual_type="image")

    def test_new_look_does_not_reuse_an_earlier_encoded_appearance(self):
        directory = library._character_directory(self.character["id"])
        (directory / "reference.safetensors").write_bytes(b"old encode")
        library._update_character(self.character["id"], refmod={
            "storage_name": "reference.safetensors", "kind": "image", "tokens": 4, "mode": "encode"})
        card = library.add_character_version(
            self.character["id"], visual_path=str(self.upload("new.png", b"new")), visual_type="image")
        self.assertNotIn("refmod", card)
        self.assertIsNone(library._refmod_file(directory, library._get_character_record(self.character["id"])))
        self.assertEqual(Path(card["versions"][1]["refmod"]["path"]).read_bytes(), b"old encode")
        voice_only = library.add_character_version(
            self.character["id"], voice_path=str(self.upload("v2.wav", b"v2")))
        self.assertNotIn("refmod", voice_only)

    def test_edit_routes(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from services import character_transfer

        app = FastAPI()
        app.include_router(character_transfer.build_router(lambda operation, update: operation()))
        client = TestClient(app)
        character_id = self.character["id"]
        response = client.patch(f"/api/v1/characters/{character_id}", json={"name": "Blake"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["name"], "Blake")
        response = client.post(f"/api/v1/characters/{character_id}/versions", json={
            "visual_path": str(self.upload("look.png", b"look")), "visual_type": "image",
            "label": "Rain", "primary": False})
        self.assertEqual(response.status_code, 200, response.text)
        look = response.json()["versions"][1]
        response = client.patch(f"/api/v1/characters/{character_id}/versions/{look['id']}", json={"notes": "wet"})
        self.assertEqual(response.json()["versions"][1]["notes"], "wet")
        response = client.post(f"/api/v1/characters/{character_id}/versions/{look['id']}/primary")
        self.assertEqual(response.json()["version"]["label"], "Rain")
        self.assertEqual(client.post(f"/api/v1/characters/{character_id}/versions/v12345678/primary").status_code, 404)
        self.assertEqual(client.patch(f"/api/v1/characters/{character_id}", json=["x"]).status_code, 400)
        self.assertEqual(client.post(f"/api/v1/characters/{character_id}/versions", json={}).status_code, 400)


@unittest.skipUnless(importlib.util.find_spec("torch") and importlib.util.find_spec("safetensors"),
                     "RefMod export needs torch and safetensors")
class CharacterVersionExportTests(CharacterVersionTests.__base__):
    def setUp(self):
        import torch
        from PIL import Image

        self.temp = tempfile.TemporaryDirectory()
        self.cwd = os.getcwd()
        os.chdir(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(os.chdir, self.cwd)
        uploads = Path.cwd() / "uploads"
        uploads.mkdir()
        self.first, self.second = uploads / "first.png", uploads / "second.png"
        Image.new("RGB", (64, 64), (10, 20, 30)).save(self.first)
        Image.new("RGB", (64, 64), (200, 20, 30)).save(self.second)
        probe = mock.patch.object(library, "_probe_duration", return_value=3.0)
        probe.start()
        self.addCleanup(probe.stop)
        self.latents = [torch.zeros(1, 24, 1, 4, 4), torch.ones(1, 24, 1, 4, 4)]

    def test_each_version_keeps_its_own_encode(self):
        import torch
        from services import refmod

        character = library.create_character(name="Blaine", visual_path=str(self.first), visual_type="image")
        library.export_character(character["id"], encode_visual=lambda *_: self.latents[0])
        first_encode = Path(library.get_character(character["id"])["refmod"]["path"])
        self.assertEqual(first_encode.name, "reference.safetensors")
        library.add_character_version(character["id"], visual_path=str(self.second), visual_type="image")
        output = library.export_character(character["id"], encode_visual=lambda *_: self.latents[1])
        card = library.get_character(character["id"])
        self.assertNotEqual(Path(card["refmod"]["path"]), first_encode)
        _, tensors = refmod.load_refmod(first_encode)
        self.assertTrue(torch.equal(tensors["latent"], self.latents[0]))
        _, exported = refmod.load_refmod(output)
        self.assertTrue(torch.equal(exported["latent"], self.latents[1]))
        self.assertEqual(card["versions"][1]["refmod"]["path"], str(first_encode.resolve()))


if __name__ == "__main__":
    unittest.main()


class FaceRefinerVersionTests(unittest.TestCase):
    """Face Refiner must refine toward the look a scene used, not today's primary."""

    def setUp(self):
        from PIL import Image
        from services import face_refiner
        self.refiner = face_refiner
        self.temp = tempfile.TemporaryDirectory()
        self.cwd = os.getcwd()
        os.chdir(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(os.chdir, self.cwd)
        uploads = Path.cwd() / "uploads"
        uploads.mkdir()
        probe = mock.patch.object(library, "_probe_duration", return_value=3.0)
        probe.start()
        self.addCleanup(probe.stop)
        for name, color in (("first.png", (255, 0, 0)), ("second.png", (0, 0, 255))):
            Image.new("RGB", (8, 8), color).save(uploads / name)
        self.character = library.create_character(
            name="Blaine", visual_path=str(uploads / "first.png"), visual_type="image")
        self.old_visual = self.character["visual"]["path"]
        self.updated = library.add_character_version(
            self.character["id"], visual_path=str(uploads / "second.png"), visual_type="image", label="Suit")
        self.new_version = self.updated["version"]["id"]

    def color(self, version_id=None):
        return self.refiner.character_image(self.character["id"], version_id).getpixel((0, 0))

    def test_uses_named_version_and_falls_back_to_primary(self):
        self.assertEqual(self.color(), (0, 0, 255))
        self.assertEqual(self.color("original"), (255, 0, 0))
        self.assertEqual(self.color("v00000000"), (0, 0, 255))

    def test_older_output_is_matched_by_the_file_it_used(self):
        cid = self.character["id"]
        references = [
            {"type": "audio", "path": "/elsewhere/voice.wav", "library_character_id": cid},
            {"type": "image", "path": self.old_visual, "library_character_id": cid},
        ]
        self.assertEqual(self.refiner.reference_versions(references), {cid: "original"})
        named = [{"type": "image", "path": self.old_visual, "library_character_id": cid,
                  "library_version_id": self.new_version}]
        self.assertEqual(self.refiner.reference_versions(named), {cid: self.new_version})
        unknown = [{"type": "image", "path": "/copied/elsewhere.png", "library_character_id": cid}]
        self.assertEqual(self.refiner.reference_versions(unknown), {})

    def test_reads_the_references_saved_with_an_output(self):
        source = Path.cwd() / "scene.mp4"
        source.write_bytes(b"video")
        refs = [{"type": "image", "path": self.old_visual, "library_character_id": self.character["id"]}]
        source.with_suffix(".meta.json").write_text(json.dumps({"params": {"minimax_h3_references": refs}}))
        self.assertEqual(self.refiner.source_characters(source), [self.character["id"]])
        self.assertEqual(self.refiner.reference_versions(self.refiner.source_references(source)),
                         {self.character["id"]: "original"})
        self.assertEqual(self.refiner.source_references(Path.cwd() / "missing.mp4"), [])
