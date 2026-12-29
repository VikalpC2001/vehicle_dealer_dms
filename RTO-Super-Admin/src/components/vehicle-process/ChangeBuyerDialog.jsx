import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { MobileInput } from '@/components/common/MobileInput'
import { IdScanOverlay } from './IdScanOverlay'
import { IdProofField } from './IdProofField'
import { useIdProofCapture } from '@/hooks/useIdProofCapture'
import { SAME_AS_MOBILE_MESSAGE, isSameAsMobile, toAlternateMobile } from '@/lib/vehicleProcess'
import { MOBILE_MESSAGE, MOBILE_PATTERN } from '@/lib/inputMasks'
import { t } from '@/i18n'

const EMPTY = { personName: '', mobileNumber: '', alternateMobile: '', address: '' }

/**
 * Collects a NEW buyer's details plus an optional ID-proof document, then calls `onSubmit` with
 * `{ personName, mobileNumber, alternateMobile, address, buyerIdImageName }` (`alternateMobile` = the
 * optional "Other number": 10 digits, or `null`; it can't repeat the mobile). Used by the "Change
 * Buyer" flow (the current buyer is cancelled and this new buyer is added).
 *
 * A single "Upload Buyer ID" action does both jobs: for an image it crops → runs ID OCR to auto-fill
 * name & address → and stores that same image as the buyer's ID (`buyerIdImageName`); a PDF is stored
 * as-is (no OCR). Re-uploading replaces the stored ID. The server links the ID to the new buyer. When
 * the "Buyer ID" category captures both sides, front + back are combined into that one image (see
 * `useIdProofCapture`).
 *
 * The parent remounts this via a changing `key` on each open (see PersonsPanel), so state starts
 * fresh every time — no reset-on-open effect, and an upload abandoned in a prior open can't leak
 * into a later one (it resolves against the discarded instance).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {(values: object) => Promise<void>|void} props.onSubmit
 * @param {boolean} [props.loading]
 */
export function ChangeBuyerDialog({ open, onOpenChange, onSubmit, loading }) {
  const [form, setForm] = useState(EMPTY)
  // Optional buyer ID: OCR fills the name & address (a two-sided "Buyer ID": front + back combined).
  const idCapture = useIdProofCapture({
    personType: 'BUYER',
    onFields: (fields) =>
      setForm((f) => ({
        ...f,
        personName: fields.name || f.personName,
        address: fields.address || f.address,
      })),
  })
  const busy = idCapture.busy
  const buyerIdImageName = idCapture.idImageName

  const mobileInvalid = form.mobileNumber.length > 0 && !MOBILE_PATTERN.test(form.mobileNumber)
  // The optional other number: empty, or 10 digits that differ from the mobile.
  const alternateError =
    form.alternateMobile.length > 0 && !MOBILE_PATTERN.test(form.alternateMobile)
      ? `${MOBILE_MESSAGE}.`
      : isSameAsMobile(form.mobileNumber, form.alternateMobile)
        ? SAME_AS_MOBILE_MESSAGE
        : null
  const canSave = form.personName.trim() && MOBILE_PATTERN.test(form.mobileNumber) && !alternateError && !busy

  const submit = (e) => {
    e.preventDefault()
    if (!canSave) return
    onSubmit({
      personName: form.personName.trim(),
      mobileNumber: form.mobileNumber.trim(),
      alternateMobile: toAlternateMobile(form.alternateMobile),
      address: form.address.trim() || null,
      buyerIdImageName: buyerIdImageName || undefined,
    })
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* Capped + scrollable so the Change Buyer button stays reachable on short phone screens. */}
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('Change Buyer')}</DialogTitle>
            <DialogDescription>
              {t("The current buyer will be cancelled (kept for history) and this new buyer added. Upload the new buyer's ID to auto-fill their name & address.")}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
          <form onSubmit={submit} className="space-y-4">
            <IdProofField
              capture={idCapture}
              idPrefix="cb-buyer-id"
              label={t('Buyer ID (auto-fills from an image)')}
              uploadLabel={t('Upload Buyer ID (PDF/image)')}
              helpText={t('Image IDs are auto-read to fill name & address; PDFs are stored as-is.')}
            />

            <div className="space-y-2">
              <Label htmlFor="cb-name">{t('Name')}</Label>
              <Input
                id="cb-name"
                placeholder={t('Full name')}
                value={form.personName}
                onChange={(e) => setForm((f) => ({ ...f, personName: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cb-mobile">{t('Mobile Number')}</Label>
                <MobileInput
                  id="cb-mobile"
                  value={form.mobileNumber}
                  onChange={(e) => setForm((f) => ({ ...f, mobileNumber: e.target.value }))}
                />
                {mobileInvalid && <p className="text-sm text-destructive">{MOBILE_MESSAGE}.</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="cb-alternate-mobile">{t('Other number (optional)')}</Label>
                <MobileInput
                  id="cb-alternate-mobile"
                  autoComplete="off"
                  value={form.alternateMobile}
                  onChange={(e) => setForm((f) => ({ ...f, alternateMobile: e.target.value }))}
                />
                {alternateError && <p className="text-sm text-destructive">{alternateError}</p>}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cb-address">{t('Address')}</Label>
              <Textarea
                id="cb-address"
                placeholder={t('Address (optional)')}
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>

            <Button type="submit" className="w-full" disabled={!canSave || loading}>
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Changing…')}</> : t('Change Buyer')}
            </Button>
          </form>
          {/* ID-scan animation while an uploaded ID is OCR-read; offers manual entry on failure. */}
          <IdScanOverlay status={idCapture.scanState} onManual={idCapture.dismissScan} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
