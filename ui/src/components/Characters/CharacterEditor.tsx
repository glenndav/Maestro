import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Loader2, Mic, Star, Upload, UserRound, X } from 'lucide-react'
import * as api from '../../api/client'
import type { SavedCharacterVersion, SavedOmniCharacter } from '../../types'
import { characterDisplayName, characterVersions, generatesFromRefmod, newVersionLabel } from '../../lib/characters'

const IMAGE_RE = /\.(png|jpe?g|webp|bmp|tiff?)$/i
const VIDEO_RE = /\.(mp4|mov|mkv|webm|avi|m4v)$/i
const fieldClass = 'w-full min-w-0 rounded-lg border border-border bg-bg-primary px-2.5 py-2 text-base text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none disabled:opacity-50 sm:text-xs'

function visualType(file: File): 'image' | 'video' | null {
  if (IMAGE_RE.test(file.name) || file.type.startsWith('image/')) return 'image'
  if (VIDEO_RE.test(file.name) || file.type.startsWith('video/')) return 'video'
  return null
}

function VersionRow({ character, version, busy, onSaved, onError }: {
  character: SavedOmniCharacter
  version: SavedCharacterVersion
  busy: boolean
  onSaved: (character: SavedOmniCharacter) => void
  onError: (message: string) => void
}) {
  const [label, setLabel] = useState(version.label)
  const [notes, setNotes] = useState(version.notes)
  const [saving, setSaving] = useState(false)
  useEffect(() => { setLabel(version.label); setNotes(version.notes) }, [version.label, version.notes])
  const run = async (operation: () => Promise<SavedOmniCharacter>) => {
    setSaving(true)
    onError('')
    try { onSaved(await operation()) } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not update this version.')
    } finally { setSaving(false) }
  }
  const saveText = () => {
    const changes: { label?: string; notes?: string } = {}
    if (label.trim() !== version.label) changes.label = label
    if (notes.trim() !== version.notes) changes.notes = notes
    if (!label.trim()) { setLabel(version.label); return }
    if (Object.keys(changes).length) void run(() => api.updateCharacterVersion(character.id, version.id, changes))
  }
  const thumbnail = version.visual.thumbnail_url || version.visual.url
  const disabled = busy || saving
  return <li className={`flex gap-3 rounded-xl border p-2.5 ${version.primary ? 'border-accent-blue/60 bg-accent-blue/5' : 'border-border bg-bg-primary'}`}>
    <span className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-bg-tertiary">
      <span className="absolute inset-0 flex items-center justify-center text-text-muted"><UserRound size={22} /></span>
      <img src={thumbnail} alt="" loading="lazy" onError={event => { event.currentTarget.style.visibility = 'hidden' }}
        className="relative h-full w-full object-cover object-[50%_30%]" />
    </span>
    <div className="min-w-0 flex-1 space-y-1.5">
      <div className="flex items-center gap-2">
        <input aria-label={`Label for ${version.label}`} value={label} disabled={disabled} maxLength={80}
          onChange={event => setLabel(event.target.value)} onBlur={saveText}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
          className={`${fieldClass} font-medium`} />
        {version.primary
          ? <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-blue px-2 py-1 text-[10px] font-medium text-white"><Star size={11} /> Primary</span>
          : <button type="button" disabled={disabled} onClick={() => void run(() => api.makeCharacterVersionPrimary(character.id, version.id))}
              className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] text-accent-blue hover:bg-bg-hover disabled:opacity-40">
              {saving ? <Loader2 size={11} className="animate-spin" /> : 'Make primary'}
            </button>}
      </div>
      <input aria-label={`Notes for ${version.label}`} value={notes} disabled={disabled} maxLength={1000}
        placeholder="Notes, e.g. black tux, slicked-back hair" onChange={event => setNotes(event.target.value)} onBlur={saveText}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} className={fieldClass} />
      <p className="flex flex-wrap items-center gap-x-2 text-[10px] text-text-muted">
        <span>{version.visual.type === 'video' ? 'Video look' : 'Image look'}</span>
        <span className="inline-flex items-center gap-1"><Mic size={10} />{version.voice ? (version.voice_inherited ? 'Voice inherited from primary' : 'Own voice') : 'No voice'}</span>
        {version.refmod && <span>H3 RefMod</span>}
      </p>
      {version.refmod && (version.refmod.original_available === false
        ? <p className="text-[10px] text-text-muted">Generates from its H3 RefMod; there's no original media.</p>
        : <div className="space-y-0.5">
            <label className="flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
              <span>Generate from</span>
              <select aria-label={`Generate ${version.label} from`} disabled={disabled}
                value={generatesFromRefmod(version) ? 'refmod' : 'original'}
                onChange={event => void run(() => api.updateCharacterVersion(character.id, version.id, { use_refmod: event.target.value === 'refmod' }))}
                className="rounded-md border border-border bg-bg-primary px-1.5 py-1 text-[11px] text-text-primary disabled:opacity-50">
                <option value="original">Original {version.visual.type === 'video' ? 'video' : 'image'}</option>
                <option value="refmod">Compressed RefMod</option>
              </select>
            </label>
            <p className="text-[10px] text-text-muted">
              {generatesFromRefmod(version)
                ? (version.visual.type === 'video' ? '8 still views from the first 15 seconds, so no movement.' : 'A copy up to 1,024 pixels on the long side.')
                : (version.visual.type === 'video' ? 'Full video, including movement.' : 'Full image.')}
              {' '}Applies when you add the character to a scene.
            </p>
          </div>)}
      {version.voice && !version.voice_inherited && <audio controls preload="none" src={version.voice.url}
        aria-label={`${version.label} voice preview`} className="h-8 w-full" />}
    </div>
  </li>
}

export function CharacterEditor({ character: initial, characters, onClose }: {
  character: SavedOmniCharacter
  characters: SavedOmniCharacter[]
  onClose: () => void
}) {
  const id = useId()
  const [character, setCharacter] = useState(initial)
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description || '')
  const [visual, setVisual] = useState<File | null>(null)
  const [voice, setVoice] = useState<File | null>(null)
  const [useVideoVoice, setUseVideoVoice] = useState(false)
  const [label, setLabel] = useState(newVersionLabel)
  const [notes, setNotes] = useState('')
  const [primary, setPrimary] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const versions = characterVersions(character)
  const displayName = characterDisplayName(character.name)
  const duplicate = characters.some(other => other.id !== character.id
    && other.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())
  const detailsChanged = name.trim() !== character.name || description.trim() !== (character.description || '').trim()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [busy, onClose])

  const saveDetails = async () => {
    if (!name.trim()) { setError('Give this character a name.'); return }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await api.updateCharacter(character.id, { name, description })
      setCharacter(saved)
      setName(saved.name)
      setDescription(saved.description || '')
      setMessage('Saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this character.')
    } finally { setBusy(false) }
  }

  const saveVersion = async () => {
    const type = visual ? visualType(visual) : undefined
    if (visual && !type) { setError('Choose an image or video for the new look.'); return }
    if (!visual && !voice) { setError('Choose a new look, a new voice, or both.'); return }
    setBusy(true)
    setError('')
    setMessage('Uploading…')
    try {
      const visualUpload = visual ? await api.uploadImage(visual) : null
      const voiceUpload = voice ? await api.uploadAudio(voice) : null
      setMessage('Saving version…')
      const saved = await api.addCharacterVersion(character.id, {
        visual_path: visualUpload?.path,
        visual_type: type ?? undefined,
        voice_path: voiceUpload?.path,
        use_video_voice: type === 'video' && !voiceUpload && useVideoVoice,
        label,
        notes,
        primary,
      })
      setCharacter(saved)
      setVisual(null)
      setVoice(null)
      setUseVideoVoice(false)
      setLabel(newVersionLabel())
      setNotes('')
      setPrimary(true)
      setMessage(primary ? 'Saved as the new primary version.' : 'Version saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this version.')
      setMessage('')
    } finally { setBusy(false) }
  }

  const fileButton = (text: string, file: File | null, accept: string, onFile: (file: File | null) => void) => (
    <label className={`flex min-h-10 min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed px-2.5 text-xs ${file ? 'border-accent-blue/60 text-text-primary' : 'border-border text-text-secondary hover:border-border-light'}`}>
      {file ? <Check size={13} className="shrink-0 text-accent-blue" /> : <Upload size={13} className="shrink-0" />}
      <span className="min-w-0 truncate">{file ? file.name : text}</span>
      <input type="file" accept={accept} disabled={busy} className="hidden"
        onChange={event => { onFile(event.target.files?.[0] ?? null); event.currentTarget.value = '' }} />
    </label>
  )

  return createPortal(
    <div className="fixed inset-0 z-[260] flex h-[100dvh] items-center justify-center overflow-y-auto bg-black/70 p-2 backdrop-blur-sm sm:p-4"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))', paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}>
      <section role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
        className="flex max-h-full w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-border bg-bg-secondary shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id={`${id}-title`} className="min-w-0 truncate text-sm font-semibold text-text-primary">Edit {displayName}</h2>
          <button type="button" aria-label="Close character editor" disabled={busy} onClick={onClose}
            className="-mr-1 rounded-lg p-2 text-text-muted hover:bg-bg-hover hover:text-text-primary disabled:opacity-40"><X size={15} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
          <section className="space-y-2" aria-label="Name and description">
            <label className="block space-y-1 text-[11px] font-medium text-text-secondary">Name
              <input value={name} disabled={busy} maxLength={120} onChange={event => setName(event.target.value)} className={fieldClass} />
            </label>
            {duplicate && <p className="text-[11px] text-indicator-warning">Another character has this name. Prompts can't tell two characters with the same name apart.</p>}
            <label className="block space-y-1 text-[11px] font-medium text-text-secondary">Description (optional)
              <textarea value={description} disabled={busy} rows={2} maxLength={4000} onChange={event => setDescription(event.target.value)} className={`${fieldClass} resize-y`} />
            </label>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] text-text-muted">Renaming doesn't change earlier outputs or the prompt you're writing.</p>
              <button type="button" disabled={busy || !detailsChanged} onClick={() => void saveDetails()}
                className="shrink-0 rounded-lg bg-accent-blue px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">Save</button>
            </div>
          </section>

          <section className="space-y-2" aria-label="Versions">
            <h3 className="text-xs font-semibold text-text-primary">Versions</h3>
            <p className="text-[11px] text-text-muted">The primary version is used when you add {displayName} to a scene. Earlier outputs always keep the version they used.</p>
            <ul className="space-y-2">
              {versions.map(version => <VersionRow key={version.id} character={character} version={version} busy={busy}
                onSaved={setCharacter} onError={setError} />)}
            </ul>
          </section>

          <section className="space-y-2.5 rounded-xl border border-border p-3" aria-label="Add a version">
            <h3 className="text-xs font-semibold text-text-primary">Add a version</h3>
            <p className="text-[11px] text-text-muted">Upload a new look, a new voice, or both. Nothing already saved is changed.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {fileButton('Look: image or video', visual, 'image/*,video/*', file => {
                setVisual(file)
                if (!file || visualType(file) !== 'video') setUseVideoVoice(false)
              })}
              {fileButton('Voice: audio (optional)', voice, 'audio/*,video/*', setVoice)}
            </div>
            {visual && visualType(visual) === 'video' && !voice && <label className="flex items-center gap-2 text-[11px] text-text-secondary">
              <input type="checkbox" checked={useVideoVoice} disabled={busy} onChange={event => setUseVideoVoice(event.target.checked)} className="h-3.5 w-3.5 accent-accent-blue" />
              Use this video's sound as the voice
            </label>}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block space-y-1 text-[11px] font-medium text-text-secondary">Label
                <input value={label} disabled={busy} maxLength={80} onChange={event => setLabel(event.target.value)}
                  placeholder="e.g. Wedding suit" className={fieldClass} />
              </label>
              <label className="block space-y-1 text-[11px] font-medium text-text-secondary">Notes (optional)
                <input value={notes} disabled={busy} maxLength={1000} onChange={event => setNotes(event.target.value)}
                  placeholder="e.g. black tux" className={fieldClass} />
              </label>
            </div>
            <label className="flex items-start gap-2 text-[11px] text-text-secondary">
              <input type="checkbox" checked={primary} disabled={busy} onChange={event => setPrimary(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-accent-blue" />
              <span>Make this the primary version. {primary
                ? 'Anything you don’t upload is inherited from the current primary.'
                : 'Anything you don’t upload is inherited from the primary. An inherited voice follows the primary if it changes later.'}</span>
            </label>
            <button type="button" disabled={busy || (!visual && !voice)} onClick={() => void saveVersion()}
              className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent-blue px-3 text-xs font-medium text-white disabled:opacity-40">
              {busy && <Loader2 size={13} className="animate-spin" />}Save version
            </button>
          </section>
          {message && <p role="status" className="text-xs text-text-secondary">{message}</p>}
          {error && <p role="alert" className="text-xs text-indicator-error break-words">{error}</p>}
        </div>
      </section>
    </div>,
    document.body,
  )
}
