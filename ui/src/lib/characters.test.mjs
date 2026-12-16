import assert from 'node:assert/strict'
import test from 'node:test'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const {
  characterVersionReferences, characterVersions, generatesFromRefmod, primaryCharacterVersion, versionForReferences,
} = await jiti.import('./characters.ts')

const media = (name, extra = {}) => ({
  path: `/maestro/uploads/characters/abc/${name}`, filename: name, url: `/media/${name}`, storage_name: name, ...extra,
})
const original = {
  id: 'original', label: 'Original', notes: '', primary: false,
  visual: media('visual.png', { type: 'image' }), voice: media('voice.wav'),
  refmod: { path: '/maestro/uploads/characters/abc/reference.safetensors', kind: 'image', tokens: 4, mode: 'encode' },
}
const newVoice = { ...original, id: 'v11111111', label: 'New voice', primary: false, voice: media('voice-1a2b3c4d.wav') }
const suit = {
  id: 'v22222222', label: 'Wedding suit', notes: 'black tux', primary: true,
  visual: media('visual-9f8e7d6c.mp4', { type: 'video', duration_seconds: 4, has_audio: true }),
  voice: media('voice-1a2b3c4d.wav'), refmod: null,
}
const character = {
  id: 'abc', name: 'Blaine', created_at: 1, updated_at: 2, visual: suit.visual, voice: suit.voice,
  versions: [suit, newVoice, original],
}
let counter = 0
const newId = () => `ref-${++counter}`

test('older servers report the single saved look as the primary', () => {
  const legacy = { id: 'abc', name: 'Blaine', created_at: 1, updated_at: 1, visual: original.visual, voice: null }
  const [only] = characterVersions(legacy)
  assert.equal(only.id, 'original')
  assert.equal(only.primary, true)
  assert.equal(primaryCharacterVersion(character).id, 'v22222222')
})

test('outputs made before versions existed are matched by their stored file names', () => {
  const restored = [
    { id: 'a', type: 'image', path: 'C:\\Maestro\\uploads\\characters\\abc\\visual.png', filename: 'x', library_character_id: 'abc' },
    { id: 'b', type: 'audio', path: 'C:\\Maestro\\uploads\\characters\\abc\\voice.wav', filename: 'y', library_character_id: 'abc' },
  ]
  assert.equal(versionForReferences(character, restored).id, 'original')
  restored[1].path = '/elsewhere/voice-1a2b3c4d.wav'
  assert.equal(versionForReferences(character, restored).id, 'v11111111')
  assert.equal(versionForReferences(character, [{ ...restored[0], path: '/x/gone.png' }]), null)
  assert.equal(versionForReferences(character, [{ ...restored[0], library_version_id: 'v22222222' }]).id, 'v22222222')
})

test('new scenes copy the primary version and record it', () => {
  const [visual, voice] = characterVersionReferences(character, suit, newId)
  assert.equal(visual.library_version_id, 'v22222222')
  assert.equal(visual.type, 'video')
  assert.equal(visual.video_intent, 'character')
  assert.equal(visual.follow_timeline, false)
  assert.equal(visual.role, 'Blaine')
  assert.equal(voice.audio_intent, 'voice')
  assert.equal(voice.path, suit.voice.path)
})

test('switching versions keeps the name the prompt was written with', () => {
  const previous = {
    id: 'old', type: 'image', path: original.visual.path, filename: 'visual.png', role: 'Blaine (older)',
    character_name: 'Blaine', library_character_id: 'abc', remove_background: true,
  }
  const [visual] = characterVersionReferences({ ...character, name: 'Blake' }, original, newId, previous)
  assert.equal(visual.character_name, 'Blaine')
  assert.equal(visual.role, 'Blaine (older)')
  assert.equal(visual.refmod_path, original.refmod.path)
  // An encoded RefMod cannot be background-isolated, so that setting resets.
  assert.equal(visual.remove_background, false)
})

test('a RefMod is used only when the version generates from it', () => {
  assert.equal(generatesFromRefmod(original), true)
  assert.equal(generatesFromRefmod(suit), false)
  const chooseOriginal = { ...original, refmod: { ...original.refmod, use_for_generation: false } }
  assert.equal(generatesFromRefmod(chooseOriginal), false)
  const [visual] = characterVersionReferences(character, chooseOriginal, newId)
  assert.equal(visual.refmod_path, undefined)
  assert.equal(visual.path, original.visual.path)
  const [encoded] = characterVersionReferences(character, original, newId)
  assert.equal(encoded.refmod_path, original.refmod.path)
})
