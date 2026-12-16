import type { MiniMaxH3Reference, SavedCharacterVersion, SavedOmniCharacter } from '../types'

/** Friendly labels only: keep original names and filenames for imports and bindings. */
export function characterDisplayName(value: string): string {
  const filename = value.trim().split(/[\\/]/).pop() || value.trim()
  const name = filename
    .replace(/^minimaxh3_/i, '')
    .replace(/(?:\.maestro)?\.safetensors$/i, '')
    .replace(/(?:^|[_.\s-]+)refmod$/i, '')
  return (name !== filename ? name.replace(/_/g, ' ').trim() : name) || filename
}

/** Every version of a character, primary first. Older servers report only one. */
export function characterVersions(character: SavedOmniCharacter): SavedCharacterVersion[] {
  if (character.versions?.length) return character.versions
  return [{
    id: character.version?.id ?? 'original',
    label: character.version?.label ?? 'Original',
    notes: character.version?.notes ?? '',
    created_at: character.created_at,
    primary: true,
    visual: character.visual,
    voice: character.voice ?? null,
    refmod: character.refmod ?? null,
  }]
}

/** Whether new scenes use the version's compressed RefMod instead of its original media. */
export function generatesFromRefmod(version: SavedCharacterVersion): boolean {
  return Boolean(version.refmod) && version.refmod?.use_for_generation !== false
}

export function primaryCharacterVersion(character: SavedOmniCharacter): SavedCharacterVersion {
  return characterVersions(character)[0]
}

/** A default label for a new version, such as "Dec 15, 2026". */
export function newVersionLabel(): string {
  return new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

const fileName = (path?: string) => (path || '').split(/[\\/]/).pop() || ''

/**
 * Which saved version a scene's references came from. Outputs made before
 * versions existed are matched by their stored file names, which never change.
 */
export function versionForReferences(
  character: SavedOmniCharacter,
  references: MiniMaxH3Reference[],
): SavedCharacterVersion | null {
  const versions = characterVersions(character)
  const visual = references.find(reference => reference.type !== 'audio')
  if (!visual) return null
  const byId = visual.library_version_id
    ? versions.find(version => version.id === visual.library_version_id)
    : undefined
  if (byId) return byId
  const matches = versions.filter(version => fileName(version.visual.path) === fileName(visual.path))
  if (matches.length <= 1) return matches[0] ?? null
  // A voice-only version shares its look with another; the voice tells them apart.
  const voice = references.find(reference => reference.type === 'audio')
  return matches.find(version => (
    voice ? fileName(version.voice?.path) === fileName(voice.path) : !version.voice
  )) ?? matches[0]
}

/**
 * References for one character version. ``previous`` is the visual reference
 * being swapped out: its name stays, so the prompt that names it still matches.
 */
export function characterVersionReferences(
  character: SavedOmniCharacter,
  version: SavedCharacterVersion,
  newId: () => string,
  previous?: MiniMaxH3Reference,
): MiniMaxH3Reference[] {
  const visual = version.visual
  const name = previous?.character_name || character.name
  const refmod = generatesFromRefmod(version)
  const keepSettings = previous?.type === visual.type && !refmod
  const references: MiniMaxH3Reference[] = [{
    id: newId(),
    type: visual.type,
    path: visual.path,
    filename: visual.filename,
    url: visual.url,
    role: previous ? previous.role ?? name : character.name,
    character_name: name,
    library_character_id: character.id,
    library_version_id: version.id,
    refmod_path: refmod ? version.refmod?.path : undefined,
    image_intent: visual.type === 'image' ? 'identity' : undefined,
    remove_background: visual.type === 'image' ? Boolean(keepSettings && previous?.remove_background) : undefined,
    video_intent: visual.type === 'video' ? 'character' : undefined,
    follow_timeline: visual.type === 'video' ? Boolean(keepSettings && previous?.follow_timeline) : undefined,
    duration_seconds: visual.duration_seconds ?? null,
    has_audio: visual.type === 'video' ? Boolean(visual.has_audio) : undefined,
    include_audio: visual.type === 'video' ? false : undefined,
  }]
  if (version.voice) references.push({
    id: newId(),
    type: 'audio',
    path: version.voice.path,
    filename: version.voice.filename,
    url: version.voice.url,
    role: previous ? previous.role ?? name : character.name,
    character_name: name,
    library_character_id: character.id,
    library_version_id: version.id,
    audio_intent: 'voice',
    duration_seconds: version.voice.duration_seconds ?? null,
    has_audio: true,
  })
  return references
}
