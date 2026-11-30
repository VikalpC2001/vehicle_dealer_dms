import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, UserX } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { personService } from '@/services/personService'
import { getErrorMessage } from '@/lib/authErrors'
import { invalidatePaymentQueries } from '@/lib/payments'
import { toast } from '@/hooks/use-toast'
import { t, tn } from '@/i18n'

const REASON_MAX = 255

/**
 * "Revoke buyer": the only way back to Open once a vehicle has a buyer. The buyer stays in the buyer
 * history (with the reason and the sale price at the time); the vehicle goes back to Open and its sale
 * — price, sale date and how the buyer pays — is cleared. Refused while money from the buyer or their
 * bank is still recorded (those payments are voided first, on the Payments tab).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.processId
 * @param {string} [props.dealerId] - Managed dealer scope (agent).
 * @param {string} [props.buyerName]
 * @param {string} [props.title] - e.g. "Reopen this vehicle?" when opened from the status picker.
 */
export function RevokeBuyerDialog({ open, onOpenChange, processId, dealerId, buyerName, title }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          <RevokeBuyerForm
            processId={processId}
            dealerId={dealerId}
            buyerName={buyerName}
            title={title}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RevokeBuyerForm({ processId, dealerId, buyerName, title, onClose }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const mutation = useMutation({
    mutationFn: () => personService.revokeBuyer({ processId, reason: reason.trim() || null }, dealerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['persons', processId] })
      // Prefix match also refreshes the details query (status, sold date, buyer, references).
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-history'] })
      invalidatePaymentQueries(queryClient, processId)
      toast({ title: t('Buyer revoked'), description: t('The vehicle is open again. The buyer is kept in the history.'), variant: 'success' })
      onClose()
    },
    onError: (err) => setError(getErrorMessage(err)),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <UserX className="h-5 w-5 text-destructive" /> {title || t('Revoke buyer')}
        </DialogTitle>
        <DialogDescription>
          {buyerName
            ? tn("A vehicle with a buyer can't be Open. Revoke {name} to reopen it.", { name: <strong>{buyerName}</strong> })
            : t("A vehicle with a buyer can't be Open. Revoke the buyer to reopen it.")}
        </DialogDescription>
      </DialogHeader>

      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t('The buyer stays in the buyer history, with the reason and the sale price.')}</li>
        <li>{t('The vehicle goes back to Open; the sale price, sale date and how the buyer pays are cleared.')}</li>
        <li>{t('Money already received from the buyer or their bank must be voided first (Payments tab).')}</li>
      </ul>

      <div className="space-y-2">
        <Label htmlFor="revoke-reason">{t('Reason (optional)')}</Label>
        <Input
          id="revoke-reason"
          value={reason}
          maxLength={REASON_MAX}
          placeholder={t('e.g. Buyer cancelled the deal')}
          onChange={(e) => {
            setReason(e.target.value)
            setError('')
          }}
        />
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter className="gap-2 sm:gap-0">
        <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
          {t('Keep buyer')}
        </Button>
        <Button variant="destructive" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Revoking…')}
            </>
          ) : (
            t('Revoke buyer & reopen')
          )}
        </Button>
      </DialogFooter>
    </>
  )
}
