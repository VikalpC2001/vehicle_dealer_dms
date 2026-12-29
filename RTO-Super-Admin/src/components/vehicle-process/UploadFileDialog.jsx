import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { FileUploadInput } from '@/components/vehicle-process/FileUploadInput'
import { FrontBackCapture } from '@/components/vehicle-process/FrontBackCapture'
import { ImageCropperDialog } from '@/components/vehicle-process/ImageCropperDialog'
import { validateImageFile } from '@/services/uploadService'
import { isPdfFile } from '@/lib/vehicleProcess'
import { collageVertical } from '@/lib/image'
import { t } from '@/i18n'

const NO_SIDES = { front: null, back: null }

/** Revokes a preview object URL when it changes or the form unmounts. */
function useRevokeOnChange(url) {
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
}

/**
 * The form body of {@link UploadFileDialog}. Kept as a separate component so Radix remounts it fresh
 * each time the dialog opens (the state resets on open without a reset effect). Never rendered when
 * the dialog is closed.
 */
function UploadFileForm({
  onOpenChange,
  title,
  description,
  submitLabel,
  submitting,
  withName,
  nameLabel,
  namePlaceholder,
  nameOptions,
  bothSide,
  onSubmit,
}) {
  // When `nameOptions` has entries, the free-text name field becomes a required category <Select>
  // whose chosen value plays the exact role the typed name plays (passed as onSubmit's 2nd arg).
  const selectMode = Array.isArray(nameOptions) && nameOptions.length > 0
  const [name, setName] = useState('')
  const [selectedName, setSelectedName] = useState('')
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [isPdf, setIsPdf] = useState(false)
  const [error, setError] = useState(null)
  // Raw image awaiting crop, and which slot it is for (images open the cropper first; PDFs skip it).
  const [cropTarget, setCropTarget] = useState(null) // { side: 'single'|'front'|'back', file }
  // Two-sided documents: the front and back images, combined into one image on submit.
  const [sides, setSides] = useState(NO_SIDES)
  const [singlePage, setSinglePage] = useState(false)
  const [combining, setCombining] = useState(false)

  // The chosen category decides (select mode); otherwise the caller's `bothSide` (e.g. Replace).
  const selectedOption = selectMode ? nameOptions.find((opt) => opt.value === selectedName) : null
  const twoSided = selectMode ? Boolean(selectedOption?.bothSide) : Boolean(bothSide)
  const frontBack = twoSided && !singlePage

  // Revoke the current object URLs when they change / on unmount to avoid leaks.
  useRevokeOnChange(previewUrl)
  useRevokeOnChange(sides.front?.url)
  useRevokeOnChange(sides.back?.url)

  // Accept a final file (already validated, and cropped when it's an image) into the form.
  const applyFile = (accepted) => {
    setError(null)
    setFile(accepted)
    setPreviewUrl(URL.createObjectURL(accepted))
    setIsPdf(isPdfFile(accepted))
  }

  const handleClear = () => {
    setFile(null)
    setPreviewUrl(null)
    setIsPdf(false)
    setError(null)
    setCropTarget(null)
  }

  // Every picked file goes away (another category, or the single-page switch changed).
  const resetFiles = () => {
    handleClear()
    setSides(NO_SIDES)
  }

  const handleSelect = (selected, side = 'single') => {
    const check = validateImageFile(selected)
    if (!check.ok) {
      if (side === 'single') {
        setFile(null)
        setPreviewUrl(null)
        setIsPdf(false)
      }
      setError(check.error)
      return
    }
    setError(null)
    // PDFs can't be cropped or combined — a PDF is the whole document, so it goes in as one file
    // (a two-sided category switches to "single page" for it), like the create wizard.
    if (isPdfFile(selected)) {
      if (side !== 'single') {
        setSides(NO_SIDES)
        setSinglePage(true)
      }
      applyFile(selected)
      return
    }
    setCropTarget({ side, file: selected })
  }

  const handleCropped = (cropped) => {
    const side = cropTarget?.side ?? 'single'
    setCropTarget(null)
    if (side === 'single') {
      applyFile(cropped)
      return
    }
    setSides((prev) => ({ ...prev, [side]: { file: cropped, url: URL.createObjectURL(cropped) } }))
  }

  const clearSide = (side) => setSides((prev) => ({ ...prev, [side]: null }))

  // A picked file stays when the new category takes the same kind of capture (one file vs front + back).
  const changeCategory = (value) => {
    const nextTwoSided = Boolean(nameOptions.find((opt) => opt.value === value)?.bothSide)
    setSelectedName(value)
    if (nextTwoSided !== twoSided) {
      resetFiles()
      setSinglePage(false)
    }
  }

  const changeSinglePage = (value) => {
    resetFiles()
    setSinglePage(value)
  }

  const resolvedName = selectMode ? selectedName : name.trim()
  const nameValid = selectMode ? selectedName.length > 0 : (!withName || name.trim().length > 0)
  const hasFile = frontBack ? Boolean(sides.front && sides.back) : Boolean(file)
  const busy = submitting || combining
  const canSubmit = hasFile && nameValid && !busy

  const handleSubmit = async () => {
    if (!frontBack) {
      onSubmit(file, resolvedName)
      return
    }
    setCombining(true)
    setError(null)
    try {
      const base = (resolvedName || 'document').replace(/[\\/]/g, '-')
      const merged = await collageVertical(sides.front.file, sides.back.file, `${base}.webp`)
      if (!merged) throw new Error(t('Could not process the document image.'))
      onSubmit(merged, resolvedName)
    } catch (err) {
      setError(err?.message || t('Could not process the document image.'))
    } finally {
      setCombining(false)
    }
  }

  const singleInput = (
    <FileUploadInput
      id="upload-file-input"
      label={t('File')}
      showLabel={false}
      status={error ? 'error' : submitting ? 'uploading' : 'idle'}
      previewUrl={previewUrl}
      isPdf={isPdf}
      error={error}
      onSelect={(selected) => handleSelect(selected)}
      onClear={handleClear}
    />
  )

  const cropBase = (cropTarget?.file?.name ?? 'image').replace(/\.[^.]+$/, '')

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>

      <div className="space-y-4">
        {selectMode ? (
          <div className="space-y-2">
            <Label htmlFor="upload-file-category">{nameLabel}</Label>
            <Select value={selectedName} onValueChange={changeCategory} disabled={busy}>
              <SelectTrigger id="upload-file-category">
                <SelectValue placeholder={t('Select a document category')} />
              </SelectTrigger>
              <SelectContent>
                {nameOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}{opt.required ? ' *' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : withName && (
          <div className="space-y-2">
            <Label htmlFor="upload-file-name">{nameLabel}</Label>
            <Input
              id="upload-file-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={namePlaceholder}
              maxLength={255}
            />
          </div>
        )}

        {twoSided ? (
          <FrontBackCapture
            idPrefix="upload-file"
            singlePage={singlePage}
            onSinglePageChange={changeSinglePage}
            front={sides.front}
            back={sides.back}
            onSelect={(side, selected) => handleSelect(selected, side)}
            onClear={clearSide}
            status={busy ? 'combining' : 'idle'}
          >
            {singleInput}
          </FrontBackCapture>
        ) : (
          singleInput
        )}
        {frontBack && error && <p className="text-sm text-destructive">{error}</p>}
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button onClick={handleSubmit} disabled={!canSubmit}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {submitLabel}
        </Button>
      </DialogFooter>

      <ImageCropperDialog
        open={Boolean(cropTarget)}
        file={cropTarget?.file ?? null}
        // getCroppedFile emits WebP and sets the extension to match the encoded type, so the passed
        // name only needs a readable base, with a .webp extension.
        fileName={cropTarget?.side && cropTarget.side !== 'single' ? `${cropBase}-${cropTarget.side}.webp` : `${cropBase}.webp`}
        onCancel={() => setCropTarget(null)}
        onCropped={handleCropped}
      />
    </>
  )
}

/**
 * A small dialog that picks one file (optionally with a free-text name) and hands it back via
 * `onSubmit(file, name)` — the parent owns the actual upload + mutation and closes the dialog on
 * success. Used to add a named document, replace a document's file, and add a vehicle photo. The
 * file is validated client-side on select (matching the upload constraints); the parent drives the
 * busy state through `submitting`. State resets on every open (the form remounts).
 *
 * A two-sided document (an option with `bothSide`, or `bothSide` itself) asks for a Front and a Back
 * image instead — or one file when "Front & back are on a single page" is on — and the two images
 * are combined into ONE image before `onSubmit`, like the create-process wizard.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.title
 * @param {string} [props.description]
 * @param {string} [props.submitLabel]
 * @param {boolean} [props.submitting]
 * @param {boolean} [props.withName] - show a required free-text name field (used as the document category)
 * @param {string} [props.nameLabel]
 * @param {string} [props.namePlaceholder]
 * @param {Array<{ value: string, label: string, required?: boolean, bothSide?: boolean }>} [props.nameOptions] -
 *   when non-empty, replaces the free-text name field with a required category <Select>; the chosen
 *   value is passed as onSubmit's 2nd arg (same role the typed name plays). `bothSide` options capture
 *   front + back.
 * @param {boolean} [props.bothSide] - without `nameOptions`: capture front + back (e.g. replacing a
 *   two-sided document).
 * @param {(file: File, name: string) => void} props.onSubmit
 */
export function UploadFileDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel = t('Save'),
  submitting = false,
  withName = false,
  nameLabel = t('Name'),
  namePlaceholder = '',
  nameOptions,
  bothSide = false,
  onSubmit,
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <UploadFileForm
          onOpenChange={onOpenChange}
          title={title}
          description={description}
          submitLabel={submitLabel}
          submitting={submitting}
          withName={withName}
          nameLabel={nameLabel}
          namePlaceholder={namePlaceholder}
          nameOptions={nameOptions}
          bothSide={bothSide}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}
