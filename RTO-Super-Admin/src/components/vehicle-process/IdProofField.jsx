import { useRef } from 'react'
import { Loader2, ScanLine, FileText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ImageCropperDialog } from './ImageCropperDialog'
import { FrontBackCapture } from './FrontBackCapture'
import { DOCUMENT_MIME_TYPES } from '@/lib/vehicleProcess'
import { t } from '@/i18n'

/**
 * The OPTIONAL ID-proof upload of a buyer/seller form, driven by `useIdProofCapture`. One "Upload ID"
 * button, or — for a two-sided ID category — Front + Back slots that are combined into one image
 * (with the "Front & back are on a single page" switch for a one-page ID).
 *
 * @param {object} props
 * @param {ReturnType<import('@/hooks/useIdProofCapture').useIdProofCapture>} props.capture
 * @param {string} props.idPrefix - unique prefix for the file inputs' ids
 * @param {string} props.label
 * @param {string} props.uploadLabel - the single upload button's text
 * @param {string} [props.helpText]
 */
export function IdProofField({ capture, idPrefix, label, uploadLabel, helpText }) {
  const fileRef = useRef(null)
  const { busy } = capture

  const handlePick = (e) => {
    const file = e.target.files?.[0]
    if (fileRef.current) fileRef.current.value = ''
    if (file) capture.selectFile(file)
  }

  const single = capture.idImageName ? (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{capture.idFileName || t('ID uploaded')}</span>
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          {t('Replace')}
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label={t('Remove ID')} disabled={busy} onClick={capture.remove}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  ) : (
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
      {busy ? (
        <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> {t('Processing…')}</>
      ) : (
        <><ScanLine className="mr-1.5 h-4 w-4" /> {uploadLabel}</>
      )}
    </Button>
  )

  // Front + back are combined into one stored image: "done" once that image is stored.
  const sidesStatus = busy ? 'combining' : capture.idImageName ? 'done' : 'idle'

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {capture.bothSide ? (
        <FrontBackCapture
          idPrefix={idPrefix}
          singlePage={capture.singlePage}
          onSinglePageChange={capture.setSinglePage}
          front={capture.sides.front}
          back={capture.sides.back}
          onSelect={(side, file) => capture.selectFile(file, side)}
          onClear={capture.clearSide}
          status={sidesStatus}
          disabled={busy}
        >
          {single}
        </FrontBackCapture>
      ) : (
        single
      )}
      <input
        ref={fileRef}
        type="file"
        accept={DOCUMENT_MIME_TYPES.join(',')}
        className="hidden"
        onChange={handlePick}
      />
      {helpText && <p className="text-xs text-muted-foreground">{helpText}</p>}

      <ImageCropperDialog
        open={Boolean(capture.cropTarget)}
        file={capture.cropTarget?.file ?? null}
        fileName={
          capture.cropTarget?.side && capture.cropTarget.side !== 'single'
            ? `id-proof-${capture.cropTarget.side}.webp`
            : 'id-proof.webp'
        }
        onCancel={capture.cancelCrop}
        onCropped={capture.onCropped}
      />
    </div>
  )
}
