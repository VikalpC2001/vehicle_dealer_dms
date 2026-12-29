import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion, AnimatePresence } from 'framer-motion'
import { Loader2, Check } from 'lucide-react'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { parseValidationErrors } from '@/lib/authErrors'
import { IdScanOverlay } from './IdScanOverlay'
import { IdProofField } from './IdProofField'
import { useIdProofCapture } from '@/hooks/useIdProofCapture'
import { SAME_AS_MOBILE_MESSAGE, isSameAsMobile, toAlternateMobile } from '@/lib/vehicleProcess'
import { mobileField, normalizeMobile, optionalMobileField } from '@/lib/inputMasks'
import { t } from '@/i18n'

export const personSchema = z
  .object({
    personName: z.string().min(1, t('Name is required')).max(255),
    mobileNumber: mobileField,
    // Optional second phone ("Other number"): empty or 10 digits, never the same as mobileNumber.
    alternateMobile: optionalMobileField,
    address: z.string().optional().or(z.literal('')),
    personType: z.enum(['SELLER', 'BUYER']),
  })
  .superRefine((val, ctx) => {
    if (isSameAsMobile(val.mobileNumber, val.alternateMobile)) {
      ctx.addIssue({ code: 'custom', path: ['alternateMobile'], message: SAME_AS_MOBILE_MESSAGE })
    }
  })

export const defaultPersonValues = {
  personName: '',
  mobileNumber: '',
  alternateMobile: '',
  address: '',
  personType: 'BUYER',
}

/**
 * Add/edit a buyer or seller, with an OPTIONAL ID-proof document. A single "Upload ID" action does
 * both jobs: an image is cropped → run through ID OCR to auto-fill name & address → and stored as the
 * person's ID; a PDF is stored as-is (no OCR). The stored key is submitted as `idImageName`, which the
 * server links to the person so it appears in the Documents grid (for the active person).
 *
 * Submits `{ personName, mobileNumber, alternateMobile, address, personType, idImageName? }` —
 * `alternateMobile` (the optional "Other number") is the 10 digits or `null`, so clearing it in an edit
 * removes it. A prefilled `defaultValues.alternateMobile` (null or an older format) is normalized to
 * 10 digits. The parent remounts this per open (a changing `key`, see PersonsPanel) so an upload never
 * leaks between opens.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.title
 * @param {object} [props.defaultValues]
 * @param {boolean} [props.lockType] - Disable the SELLER/BUYER switch (e.g. "Add buyer").
 * @param {(values: object) => Promise<void>} props.onSubmit
 * @param {boolean} [props.loading]
 * @param {string} [props.submitLabel]
 * @param {boolean} [props.successView] - after a successful submit, crossfade to a success animation
 *   inside this SAME dialog (no resize) instead of letting the parent close it.
 * @param {string} [props.successTitle]
 * @param {string} [props.successDescription]
 * @param {() => void} [props.onDone] - called when the success "Done" button is clicked.
 */
export function PersonFormDialog({
  open,
  onOpenChange,
  title,
  defaultValues,
  lockType = false,
  onSubmit,
  loading,
  submitLabel = t('Save'),
  successView = false,
  successTitle,
  successDescription,
  onDone,
}) {
  // The parent remounts this dialog per open (key={personNonce} in PersonsPanel), so useForm's
  // defaultValues initialize fresh each time — no reset-on-open effect (which, keyed on the inline
  // defaultValues object, would also re-fire on any parent re-render and wipe OCR-autofilled fields).
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(personSchema),
    defaultValues: {
      ...defaultPersonValues,
      ...defaultValues,
      alternateMobile: normalizeMobile(defaultValues?.alternateMobile),
    },
  })

  const personType = watch('personType')
  const isSeller = personType === 'SELLER'

  // ID-proof upload (kept fresh per open via the parent's remount key). OCR fills name & address; a
  // two-sided ID category ("Buyer ID" with "Capture both sides") asks for front + back, combined.
  const idCapture = useIdProofCapture({
    personType,
    onFields: (fields) => {
      if (fields.name) setValue('personName', fields.name, { shouldDirty: true })
      if (fields.address) setValue('address', fields.address, { shouldDirty: true })
    },
  })
  const { busy, idImageName } = idCapture

  // When successView is on, a resolved submit swaps the body to a success animation (same dialog).
  const [submitted, setSubmitted] = useState(false)

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit({
        ...values,
        alternateMobile: toAlternateMobile(values.alternateMobile),
        address: values.address?.trim() || null,
        idImageName: idImageName || undefined,
      })
      if (successView) setSubmitted(true)
    } catch (err) {
      const fieldErrors = parseValidationErrors(err)
      Object.entries(fieldErrors).forEach(([field, message]) => setError(field, { message }))
    }
  }

  const showSuccess = successView && submitted

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* Capped + scrollable so the Save button stays reachable on short phone screens. */}
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{showSuccess ? successTitle || t('Success') : title}</DialogTitle>
            <DialogDescription>
              {showSuccess
                ? successDescription || t('Done.')
                : t('Buyer and seller details for this process.')}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
          <form
            onSubmit={handleSubmit(handleFormSubmit)}
            className="space-y-4"
            aria-hidden={showSuccess || undefined}
            style={showSuccess ? { pointerEvents: 'none' } : undefined}
          >
            <IdProofField
              capture={idCapture}
              idPrefix="person-id"
              label={
                isSeller
                  ? t('Seller ID (optional — auto-fills from an image)')
                  : t('Buyer ID (optional — auto-fills from an image)')
              }
              uploadLabel={isSeller ? t('Upload Seller ID (PDF/image)') : t('Upload Buyer ID (PDF/image)')}
              helpText={t("Image IDs are auto-read to fill name & address and stored as this person's ID; PDFs are stored as-is.")}
            />

            <div className="space-y-2">
              <Label htmlFor="personType">{t('Type')}</Label>
              <Select value={personType} onValueChange={(v) => setValue('personType', v)} disabled={lockType}>
                <SelectTrigger id="personType">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELLER">{t('Seller')}</SelectItem>
                  <SelectItem value="BUYER">{t('Buyer')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="personName">{t('Name')}</Label>
              <Input id="personName" placeholder={t('Full name')} {...register('personName')} />
              {errors.personName && <p className="text-sm text-destructive">{errors.personName.message}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="mobileNumber">{t('Mobile Number')}</Label>
                <MobileInput id="mobileNumber" {...register('mobileNumber')} />
                {errors.mobileNumber && <p className="text-sm text-destructive">{errors.mobileNumber.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="alternateMobile">{t('Other number (optional)')}</Label>
                <MobileInput id="alternateMobile" autoComplete="off" {...register('alternateMobile')} />
                {errors.alternateMobile && <p className="text-sm text-destructive">{errors.alternateMobile.message}</p>}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="address">{t('Address')}</Label>
              <Textarea id="address" placeholder={t('Address (optional)')} {...register('address')} />
            </div>

            <Button type="submit" className="w-full" disabled={loading || busy}>
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving...')}</> : submitLabel}
            </Button>
          </form>

          {/* ID-scan animation while an uploaded ID is OCR-read; offers manual entry on failure. */}
          <IdScanOverlay status={idCapture.scanState} onManual={idCapture.dismissScan} />

          {/* Success animation — overlays the (still-mounted) form so the dialog keeps its size. */}
          <AnimatePresence>
            {showSuccess && (
              <motion.div
                className="absolute inset-0 flex flex-col items-center justify-center gap-5 rounded-md bg-card text-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                <div className="relative flex h-20 w-20 items-center justify-center">
                  <motion.span
                    className="absolute inset-0 rounded-full bg-success/20"
                    initial={{ scale: 0.4, opacity: 0.7 }}
                    animate={{ scale: 1.6, opacity: 0 }}
                    transition={{ duration: 0.9, ease: 'easeOut', repeat: Infinity, repeatDelay: 0.4 }}
                  />
                  <motion.div
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-success"
                    initial={{ scale: 0, rotate: -25 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 16 }}
                  >
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 0.14, type: 'spring', stiffness: 320, damping: 14 }}
                    >
                      <Check className="h-8 w-8" strokeWidth={3} />
                    </motion.span>
                  </motion.div>
                </div>
                <Button className="w-full" onClick={() => (onDone ? onDone() : onOpenChange(false))}>
                  {t('Done')}
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
