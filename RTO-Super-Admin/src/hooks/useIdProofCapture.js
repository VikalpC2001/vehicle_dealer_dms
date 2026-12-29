import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { uploadCategoryService } from '@/services/uploadCategoryService'
import { uploadService, validateImageFile } from '@/services/uploadService'
import { aiService } from '@/services/aiService'
import { collageVertical } from '@/lib/image'
import { findPersonIdCategory, isPdfFile, mapIdProofToPerson } from '@/lib/vehicleProcess'
import { getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const NO_SIDES = { front: null, back: null }
const ID_FILE_NAME = 'id-proof.webp'

/** Revokes a preview object URL when it changes or the form unmounts. */
function useRevokeOnChange(url) {
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
}

/**
 * State for the OPTIONAL ID-proof upload of a buyer/seller form (render it with `IdProofField`).
 *
 * An image is cropped → read by ID OCR (best-effort: `onFields({ name, address })` auto-fills the
 * form) → stored, and its key is `idImageName`. A PDF is stored as-is (no OCR). When the person's ID
 * category is two-sided in the master catalog ("Buyer ID" with "Capture both sides" on), the form
 * asks for a Front and a Back image, combines them into ONE image and reads + stores that; "Front &
 * back are on a single page" falls back to one upload.
 *
 * `scanState` ('scanning' | 'failed' | null) drives the parent's `IdScanOverlay`; `dismissScan` is its
 * "enter manually" action (a late OCR result then no longer overwrites what the user types).
 *
 * @param {object} opts
 * @param {'BUYER'|'SELLER'} opts.personType
 * @param {(fields: { name?: string, address?: string }) => void} opts.onFields
 */
export function useIdProofCapture({ personType, onFields }) {
  const { data: categories = [] } = useQuery({
    queryKey: ['upload-categories'],
    queryFn: () => uploadCategoryService.getAll(),
  })
  const bothSide = Boolean(findPersonIdCategory(categories, personType)?.bothSide)

  const [singlePage, setSinglePageState] = useState(false)
  const [sides, setSides] = useState(NO_SIDES)
  const [cropTarget, setCropTarget] = useState(null) // { side: 'single'|'front'|'back', file }
  const [idImageName, setIdImageName] = useState('')
  const [idFileName, setIdFileName] = useState('')
  const [busy, setBusy] = useState(false) // combine / OCR / upload in progress
  const [scanState, setScanState] = useState(null)
  const scanDismissedRef = useRef(false)
  const onFieldsRef = useRef(onFields)
  useEffect(() => {
    onFieldsRef.current = onFields
  })

  useRevokeOnChange(sides.front?.url)
  useRevokeOnChange(sides.back?.url)

  const clearStored = () => {
    setIdImageName('')
    setIdFileName('')
  }

  const dismissScan = () => {
    scanDismissedRef.current = true
    setScanState(null)
  }

  // Store a PDF as the person's ID, as-is (no OCR).
  const storePdf = async (file) => {
    setBusy(true)
    try {
      const { fileKey } = await uploadService.uploadImage(file)
      setIdImageName(fileKey)
      setIdFileName(file.name)
    } catch (err) {
      toast({ title: t('ID upload failed'), description: getErrorMessage(err) || err.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  // Run ID OCR on a final image (best-effort auto-fill) AND store it as the person's ID.
  const storeImage = async (file) => {
    setBusy(true)
    scanDismissedRef.current = false
    setScanState('scanning') // show the ID-scan animation while OCR runs
    try {
      try {
        const data = await aiService.analyzeIdProof(file)
        const fields = mapIdProofToPerson(data)
        if (scanDismissedRef.current) {
          // User already bailed to manual entry — don't overwrite what they're typing.
        } else if (fields.name || fields.address) {
          onFieldsRef.current?.(fields)
          setScanState(null) // got something → hide the animation and let the user review/continue
          toast({ title: t('Details captured from ID'), variant: 'success' })
        } else {
          // The backend returns 200 with all-null fields for an unreadable ID (not an error), so an
          // empty result means nothing was read → offer manual entry instead of a false "captured".
          setScanState('failed')
        }
      } catch {
        // OCR is best-effort — keep the file; the overlay offers manual entry.
        if (!scanDismissedRef.current) setScanState('failed')
      }
      const { fileKey } = await uploadService.uploadImage(file)
      setIdImageName(fileKey)
      setIdFileName(ID_FILE_NAME)
    } catch (err) {
      toast({ title: t('ID upload failed'), description: getErrorMessage(err) || err.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  /** A raw file was picked for the single upload or for one side. */
  const selectFile = (file, side = 'single') => {
    const check = validateImageFile(file)
    if (!check.ok) {
      toast({ title: t('Invalid file'), description: check.error, variant: 'destructive' })
      return
    }
    // The single upload (and a PDF, which is always the whole ID) means "one page".
    if (side === 'single' || isPdfFile(file)) {
      setSides(NO_SIDES)
      setSinglePageState(true)
    }
    if (isPdfFile(file)) {
      void storePdf(file)
      return
    }
    setCropTarget({ side, file }) // image: crop first
  }

  const cancelCrop = () => setCropTarget(null)

  const onCropped = (cropped) => {
    const side = cropTarget?.side ?? 'single'
    setCropTarget(null)
    if (side === 'single') {
      void storeImage(cropped)
      return
    }
    const next = { ...sides, [side]: { file: cropped, url: URL.createObjectURL(cropped) } }
    setSides(next)
    clearStored() // a new side replaces any combined ID
    if (next.front && next.back) {
      // Both sides captured → combine, then read + store the combined image.
      setBusy(true)
      collageVertical(next.front.file, next.back.file, ID_FILE_NAME)
        .then((merged) => {
          if (!merged) throw new Error(t('Could not process the document image.'))
          return storeImage(merged)
        })
        .catch((err) => {
          setBusy(false)
          toast({ title: t('ID upload failed'), description: err?.message, variant: 'destructive' })
        })
    }
  }

  const clearSide = (side) => {
    setSides((prev) => ({ ...prev, [side]: null }))
    clearStored()
  }

  /** "Front & back are on a single page" switched: start that capture afresh. */
  const setSinglePage = (value) => {
    setSides(NO_SIDES)
    clearStored()
    setSinglePageState(value)
  }

  /** Remove the stored ID (and any picked sides). */
  const remove = () => {
    setSides(NO_SIDES)
    clearStored()
  }

  return {
    bothSide,
    singlePage,
    setSinglePage,
    sides,
    cropTarget,
    cancelCrop,
    onCropped,
    selectFile,
    clearSide,
    remove,
    idImageName,
    idFileName,
    busy,
    scanState,
    dismissScan,
  }
}
