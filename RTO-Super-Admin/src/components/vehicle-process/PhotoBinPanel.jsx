import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Image as ImageIcon, Loader2, RotateCcw, Trash2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { PhotoGalleryDialog } from '@/components/vehicle-process/PhotoGalleryDialog'
import { processUploadPhotoService } from '@/services/processUploadPhotoService'
import { toAppImageUrl, isPdfUrl } from '@/lib/vehicleProcess'
import { getErrorMessage } from '@/lib/authErrors'
import { cn, formatDate } from '@/lib/utils'
import { useAccess } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

/** Days a deleted photo stays in the Bin (matches the backend). */
export const PHOTO_BIN_DAYS = 7

/** API codes the restore can answer with. */
const NAME_TAKEN = 4119
const VEHICLE_PHOTOS_FULL = 4114
const NOT_IN_BIN = 4120

const normalize = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/** "Name (2)", "Name (3)", … — the first one not in `taken`. */
function suggestFreeName(name, taken) {
  const used = new Set(taken.map(normalize))
  for (let n = 2; n < 100; n += 1) {
    const candidate = `${name} (${n})`
    if (!used.has(normalize(candidate))) return candidate
  }
  return name
}

function timeLeftLabel(daysLeft) {
  if (daysLeft == null) return ''
  if (daysLeft <= 0) return t('Deleted for good today')
  return daysLeft === 1 ? t('{count} day left', { count: daysLeft }) : t('{count} days left', { count: daysLeft })
}

/** Asks for a new document name when the old one is already used on this vehicle. */
function RestoreNameDialog({ item, takenNames, onCancel, onSubmit, onEdit, submitting, serverError }) {
  const [name, setName] = useState(() => (item ? suggestFreeName(item.category, takenNames) : ''))
  const [touched, setTouched] = useState(false)
  const trimmed = name.trim()
  const clash = takenNames.some((taken) => normalize(taken) === normalize(trimmed))
  const error = !trimmed
    ? t('Enter a name')
    : clash
      ? t('This name is already used. Choose another.')
      : null
  const shownError = (touched && error) || serverError

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md">
        <DialogHeader>
          <DialogTitle>{t('This name is already used')}</DialogTitle>
          <DialogDescription>
            {t('A document named “{name}” already exists on this vehicle. Give this one a new name to restore it.', {
              name: item?.category ?? '',
            })}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            setTouched(true)
            if (!error) onSubmit(trimmed)
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="bin-restore-name">{t('New name')}</Label>
            <Input
              id="bin-restore-name"
              value={name}
              maxLength={255}
              autoFocus
              aria-invalid={shownError ? true : undefined}
              onChange={(event) => {
                setName(event.target.value)
                setTouched(true)
                onEdit()
              }}
            />
            {shownError && <p className="text-sm text-destructive">{shownError}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
              {t('Restore')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The vehicle detail page's Bin tab: documents and vehicle photos deleted from this process, kept for
 * {@link PHOTO_BIN_DAYS} days. Each can be restored — a document whose name is already used asks for
 * a new name first — or deleted for good. Restore needs the `photo-bin` `restore` permission and
 * Delete forever needs `delete-forever`; without them the items are shown only.
 *
 * @param {object} props
 * @param {string} props.processId
 * @param {string} [props.dealerId] - passed by agents managing a dealer; omitted by a dealer.
 * @param {string[]} [props.documentNames] - names of the documents now on the process (for the
 *   rename suggestion and its check; the server checks again).
 */
export function PhotoBinPanel({ processId, dealerId, documentNames = [] }) {
  const queryClient = useQueryClient()
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryIndex, setGalleryIndex] = useState(0)
  const [renameItem, setRenameItem] = useState(null)
  const [renameError, setRenameError] = useState(null)
  const [deleteItem, setDeleteItem] = useState(null)
  const { can } = useAccess()
  const canRestore = can('photo-bin', 'restore')
  const canDeleteForever = can('photo-bin', 'delete-forever')

  const queryKey = ['vehicle-process', processId, 'photo-bin', dealerId ?? 'own']
  const { data: items = [], isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => processUploadPhotoService.listBin(processId, dealerId),
    enabled: Boolean(processId),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId, 'photo-bin'] })
    queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId, 'details'] })
    // A restored vehicle photo can become the list's profile thumbnail.
    queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
  }

  const restoreMutation = useMutation({
    mutationFn: ({ item, category }) =>
      processUploadPhotoService.restoreFromBin(item.processUploadPhotoId, { category }, dealerId),
    onSuccess: (restored, { item }) => {
      refresh()
      setRenameItem(null)
      setRenameError(null)
      const name = restored?.category ?? item.category
      toast({
        title: t('Restored'),
        description:
          item.kind === 'VEHICLE'
            ? t('“{name}” is back in Vehicle Photos.', { name })
            : t('“{name}” is back in Documents.', { name }),
        variant: 'success',
      })
    },
    onError: (err, { item, category }) => {
      const code = err?.response?.data?.code
      if (code === NAME_TAKEN) {
        // First clash opens the rename box; a clash on the new name shows under the field.
        if (category) setRenameError(getErrorMessage(err))
        else {
          setRenameError(null)
          setRenameItem(item)
        }
        return
      }
      if (code === NOT_IN_BIN) {
        setRenameItem(null)
        refresh()
      }
      toast({
        title: code === VEHICLE_PHOTOS_FULL ? t('Vehicle Photos is full') : t('Could not restore'),
        description:
          code === VEHICLE_PHOTOS_FULL
            ? t('A vehicle can have at most {count} photos. Delete one first, then restore this one.', { count: 5 })
            : getErrorMessage(err) || err.message,
        variant: 'destructive',
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (item) => processUploadPhotoService.deleteFromBin(item.processUploadPhotoId, dealerId),
    onSuccess: () => {
      refresh()
      setDeleteItem(null)
      toast({ title: t('Deleted for good'), variant: 'success' })
    },
    onError: (err) => {
      if (err?.response?.data?.code === NOT_IN_BIN) refresh()
      setDeleteItem(null)
      toast({ title: t('Could not delete'), description: getErrorMessage(err) || err.message, variant: 'destructive' })
    },
  })

  const restoringId = restoreMutation.isPending ? restoreMutation.variables?.item?.processUploadPhotoId : null

  return (
    <Card>
      <CardHeader className="space-y-1">
        <div className="flex items-center gap-2">
          <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <CardTitle className="text-base">{t('Bin')}</CardTitle>
        </div>
        <CardDescription>
          {t('Deleted documents and vehicle photos stay here for {days} days. Restore them, or they are deleted for good after that.', {
            days: PHOTO_BIN_DAYS,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((n) => <Skeleton key={n} className="aspect-square w-full rounded-lg" />)}
          </div>
        ) : isError ? (
          <p className="text-sm text-destructive">{t('Could not load the Bin.')}</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
              <Trash2 className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
            </div>
            <p className="font-semibold">{t('Bin is empty')}</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              {t('When you delete a document or a vehicle photo, it waits here for {days} days.', { days: PHOTO_BIN_DAYS })}
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={t('Deleted photos')}>
            {items.map((item, i) => {
              const isPdf = isPdfUrl(item.photoUrl)
              const lastDay = item.daysLeft <= 1
              const busy = restoringId === item.processUploadPhotoId
              return (
                <li key={item.processUploadPhotoId} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
                  <div className="group relative aspect-square overflow-hidden bg-muted/30">
                    {isPdf ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                        <FileText className="h-10 w-10" aria-hidden="true" />
                        <span className="text-[11px] font-medium">PDF</span>
                      </div>
                    ) : (
                      <img
                        src={toAppImageUrl(item.photoUrl)}
                        alt={item.category}
                        className="pointer-events-none h-full w-full object-cover opacity-80 grayscale-[35%] transition duration-200 group-hover:scale-105 group-hover:opacity-100 group-hover:grayscale-0"
                        loading="lazy"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setGalleryIndex(i)
                        setGalleryOpen(true)
                      }}
                      className="absolute inset-0 z-[1] cursor-pointer"
                      aria-label={t('View {name}', { name: item.category })}
                    />
                    <span className="pointer-events-none absolute left-1.5 top-1.5 z-[2] inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
                      {item.kind === 'VEHICLE' ? <ImageIcon className="h-3 w-3" aria-hidden="true" /> : <FileText className="h-3 w-3" aria-hidden="true" />}
                      {item.kind === 'VEHICLE' ? t('Vehicle photo') : t('Document')}
                    </span>
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] truncate bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5 text-left text-xs font-medium text-white">
                      {item.category}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                      <span className="text-muted-foreground">{t('Deleted {date}', { date: formatDate(item.deletedAt) })}</span>
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 font-medium',
                          lastDay ? 'bg-destructive/10 text-destructive' : 'bg-warning/10 text-warning',
                        )}
                      >
                        {timeLeftLabel(item.daysLeft)}
                      </span>
                    </div>
                    {(canRestore || canDeleteForever) && (
                      <div className="mt-auto flex justify-end gap-1.5">
                        {canRestore && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 flex-1 px-2"
                            disabled={busy}
                            onClick={() => restoreMutation.mutate({ item })}
                          >
                            {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
                            {t('Restore')}
                          </Button>
                        )}
                        {canDeleteForever && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 shrink-0 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => setDeleteItem(item)}
                            aria-label={t('Delete {name} for good', { name: item.category })}
                            title={t('Delete forever')}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>

      <PhotoGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        photos={items}
        index={galleryIndex}
        onIndexChange={setGalleryIndex}
      />

      <RestoreNameDialog
        key={renameItem?.processUploadPhotoId ?? 'none'}
        item={renameItem}
        takenNames={documentNames}
        submitting={restoreMutation.isPending}
        serverError={renameError}
        onEdit={() => setRenameError(null)}
        onCancel={() => {
          setRenameItem(null)
          setRenameError(null)
        }}
        onSubmit={(category) => restoreMutation.mutate({ item: renameItem, category })}
      />

      <ConfirmModal
        open={Boolean(deleteItem)}
        onOpenChange={(open) => !open && setDeleteItem(null)}
        title={t('Delete forever?')}
        description={t('“{name}” and its file will be deleted for good. This cannot be undone.', { name: deleteItem?.category ?? '' })}
        confirmLabel={t('Delete forever')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(deleteItem)}
        loading={deleteMutation.isPending}
      />
    </Card>
  )
}
