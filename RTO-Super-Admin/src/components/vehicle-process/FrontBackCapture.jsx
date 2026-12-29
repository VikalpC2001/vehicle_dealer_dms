import { Loader2, CheckCircle2 } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { FileUploadInput } from './FileUploadInput'
import { t, tc } from '@/i18n'

/**
 * Capture for a two-sided document (its category has "Capture both sides" on): a Front and a Back
 * image slot, which the caller combines into ONE image, plus the "Front & back are on a single page"
 * switch. With the switch on, the caller's single-upload UI (`children`) shows instead. Looks like
 * the create-process wizard's document step.
 *
 * @param {object} props
 * @param {string} props.idPrefix - unique prefix for the two file inputs' ids
 * @param {boolean} props.singlePage - the switch; true shows `children` instead of the two slots
 * @param {(singlePage: boolean) => void} props.onSinglePageChange
 * @param {{ url: string }|null} [props.front] - picked front image (its preview URL)
 * @param {{ url: string }|null} [props.back]
 * @param {(side: 'front'|'back', file: File) => void} props.onSelect - a raw file was picked
 * @param {(side: 'front'|'back') => void} props.onClear
 * @param {'idle'|'combining'|'done'} [props.status] - combining = merging/saving (slots locked)
 * @param {boolean} [props.disabled] - lock the switch (e.g. while an upload runs)
 * @param {React.ReactNode} [props.children] - the single-upload UI
 */
export function FrontBackCapture({
  idPrefix,
  singlePage,
  onSinglePageChange,
  front,
  back,
  onSelect,
  onClear,
  status = 'idle',
  disabled = false,
  children,
}) {
  const combining = status === 'combining'
  return (
    <div className="space-y-3">
      <label className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
        <span className="text-muted-foreground">{t('Front & back are on a single page')}</span>
        <Switch checked={singlePage} onCheckedChange={onSinglePageChange} disabled={disabled || combining} />
      </label>

      {singlePage ? (
        children
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <FileUploadInput
              id={`${idPrefix}-front`}
              label={t('Front')}
              previewUrl={front?.url ?? null}
              status={combining ? 'uploading' : 'idle'}
              onSelect={(file) => onSelect('front', file)}
              onClear={() => onClear('front')}
            />
            <FileUploadInput
              id={`${idPrefix}-back`}
              label={tc('document side', 'Back')}
              previewUrl={back?.url ?? null}
              status={combining ? 'uploading' : 'idle'}
              onSelect={(file) => onSelect('back', file)}
              onClear={() => onClear('back')}
            />
          </div>
          {combining ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('Combining front & back…')}
            </p>
          ) : status === 'done' ? (
            <p className="flex items-center gap-1.5 text-xs text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> {t('Combined & saved')}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t("Add front and back — they'll be combined into one image.")}</p>
          )}
        </>
      )}
    </div>
  )
}
