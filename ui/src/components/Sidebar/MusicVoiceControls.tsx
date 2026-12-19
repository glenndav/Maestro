import { useEffect, useState } from 'react'
import { Mic } from 'lucide-react'
import { useStore } from '../../stores/useStore'
import * as api from '../../api/client'
import { webMediaSource, type WebMediaAsset } from '../../api/webMedia'
import type { SavedOmniCharacter } from '../../types'
import { characterDisplayName } from '../../lib/characters'
import { FileUploadZone } from '../shared/FileUploadZone'
import { GalleryInput } from '../shared/GalleryInput'
import { MediaUrlImportButton } from '../shared/MediaUrlImportButton'

/** Singing voice for music models with a Reference Timbre input (ACE-Step 1.5). */
export function MusicVoiceControls() {
  const voice = useStore(s => s.musicVoice)
  const setVoice = useStore(s => s.setMusicVoice)
  const [characters, setCharacters] = useState<SavedOmniCharacter[]>([])
  const [refresh, setRefresh] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    void api.fetchCharacters().then(items => {
      if (!cancelled) setCharacters(items)
    }).catch(() => {
      if (!cancelled) setCharacters([])
    })
    return () => { cancelled = true }
  }, [refresh])

  useEffect(() => {
    const reload = () => setRefresh(value => value + 1)
    window.addEventListener('focus', reload)
    window.addEventListener('maestro-characters-changed', reload)
    return () => {
      window.removeEventListener('focus', reload)
      window.removeEventListener('maestro-characters-changed', reload)
    }
  }, [])

  const chooseCharacter = (id: string) => {
    setError('')
    if (!id) { setVoice(null); return }
    const character = characters.find(item => item.id === id)
    if (!character?.voice?.path) { setError('This character has no saved voice.'); return }
    setVoice({
      path: character.voice.path,
      filename: character.voice.filename || 'voice.wav',
      characterId: character.id,
      characterName: character.name,
    })
  }

  const upload = async (file: File | WebMediaAsset) => {
    setUploading(true)
    setError('')
    try {
      const result = file instanceof File ? await api.uploadAudio(file) : webMediaSource(file)
      setVoice({ path: result.path, filename: file.name })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Voice upload failed.')
      return false
    } finally {
      setUploading(false)
    }
  }

  const listed = voice?.characterId && !characters.some(item => item.id === voice.characterId)
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <label className="text-[11px] text-text-muted uppercase tracking-wider flex items-center gap-1.5">
        <Mic size={12} /> Singing voice
      </label>
      <select aria-label="Saved character voice for the vocals" value={voice?.characterId || ''}
        disabled={uploading} onChange={event => chooseCharacter(event.target.value)}
        className="w-full rounded-lg border border-border bg-bg-tertiary p-2 text-xs text-text-primary">
        <option value="">{voice && !voice.characterId ? 'Uploaded clip' : 'No voice (the model picks a singer)'}</option>
        {listed && <option value={voice.characterId}>{characterDisplayName(voice.characterName || voice.filename)}</option>}
        {characters.map(character => (
          <option key={character.id} value={character.id} disabled={!character.voice?.path}>
            {characterDisplayName(character.name)}{character.voice?.path ? '' : ' (no voice)'}
          </option>
        ))}
      </select>
      <FileUploadZone
        label={uploading ? 'Uploading…' : 'Drop a voice clip (audio or video)'}
        accept=".wav,.mp3,.flac,.ogg,.m4a,.aac,.mp4,.mov,.mkv,.webm"
        filename={voice ? voice.filename : null}
        urlImport={<MediaUrlImportButton kind="audio" label="singing voice" disabled={uploading} onAsset={upload} />}
        onFile={file => { void upload(file) }}
        onClear={() => { setError(''); setVoice(null) }}
      />
      <GalleryInput kind="audio" label="singing voice" onFile={upload}
        disabledReason={uploading ? 'Uploading a voice clip…' : undefined} />
      {error && <p role="alert" className="text-[10px] text-red-400 leading-snug">{error}</p>}
      <p className="text-[10px] text-text-muted leading-snug">
        The vocals take on this voice's tone and texture (Reference Timbre). It sounds similar, not an exact clone.
        20–60 seconds of clean voice works best; short clips are looped. Singing clips match better than speech.
      </p>
    </div>
  )
}
