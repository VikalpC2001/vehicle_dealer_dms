import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, FileText, Plus, Trash2, Star } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { PhotoGalleryDialog } from '@/components/vehicle-process/PhotoGalleryDialog'
import { UploadFileDialog } from '@/components/vehicle-process/UploadFileDialog'
import { uploadService } from '@/services/uploadService'
import { processUploadPhotoService } from '@/services/processUploadPhotoService'
import { toAppImageUrl, isPdfUrl } from '@/lib/vehicleProcess'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { localDigits, t } from '@/i18n'

/** A process holds at most this many free-form vehicle photos (backend-enforced, 409 on exceed). */
const MAX_VEHICLE_PHOTOS = 5

/**
 * Free-form "Vehicle Photos" for a process (`VEHICLE`-kind upload rows, capped at 5). Read-only by
 * default (grid + lightbox). When `editable`, adds an "Add photo" control (disabled at the 5-photo
 * cap) and a per-tile delete. Self-contained mutations invalidate the process details query
 * (`['vehicle-process', processId, 'details']`), which both the dealer and agent-own detail pages use.
 *
 * @param {object} props
 * @param {Array<{processUploadPhotoId?: string, imageName?: string, category?: string, photoUrl: string, isStarred?: boolean}>} [props.vehiclePhotos]
 * @param {string} [props.processId]
 * @param {string} [props.dealerId] - passed by agents managing a dealer; omitted by a dealer.
 * @param {boolean} [props.editable] - The process may be edited here. Each write button also needs its
 *   own `vehicle-photos` permission: `upload`, `set-profile` or `delete`.
 */
export function VehiclePhotosPanel({ vehiclePhotos = [], processId, dealerId, editable = false }) {
  const queryClient = useQueryClient()
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryIndex, setGalleryIndex] = useState(0)
  const [addOpen, setAddOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const { can } = useAccess()
  const canUpload = editable && can('vehicle-photos', 'upload')
  const canSetProfile = editable && can('vehicle-photos', 'set-profile')
  const canDelete = editable && can('vehicle-photos', 'delete')

  const count = vehiclePhotos.length
  const atCap = count >= MAX_VEHICLE_PHOTOS

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId, 'details'] })
    // Vehicle photos drive the list-row profile thumbnail (starredPhotoUrl) — refresh the list too so
    // starring/adding/removing updates the profile image on the list immediately.
    queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
  }

  const createMutation = useMutation({
    mutationFn: async ({ file, name }) => {
      const { fileKey } = await uploadService.uploadImage(file)
      return processUploadPhotoService.create({
        processId,
        category: name,
        imageName: fileKey,
        kind: 'VEHICLE',
        dealerId,
      })
    },
    onSuccess: () => {
      invalidate()
      setAddOpen(false)
      toast({ title: t('Photo added'), variant: 'success' })
    },
    onError: (err) =>
      toast({ title: t('Could not add photo'), description: getErrorMessage(err) || err.message, variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => processUploadPhotoService.remove(id, dealerId),
    onSuccess: () => {
      invalidate()
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId, 'photo-bin'] })
      setDeleteTarget(null)
      toast({
        title: t('Moved to the Bin'),
        description: t('You can restore it from the Bin tab for {days} days.', { days: 7 }),
        variant: 'success',
      })
    },
    onError: (err) =>
      toast({ title: t('Could not remove photo'), description: getErrorMessage(err) || err.message, variant: 'destructive' }),
  })

  const setStarredMutation = useMutation({
    mutationFn: (id) => processUploadPhotoService.setStarred(id, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Set as profile photo'), variant: 'success' })
    },
    onError: (err) =>
      toast({ title: t('Could not set profile photo'), description: getErrorMessage(err) || err.message, variant: 'destructive' }),
  })

  const openGallery = (i) => {
    setGalleryIndex(i)
    setGalleryOpen(true)
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <ImageIcon className="h-4 w-4 text-muted-foreground" />
          {t('Vehicle Photos')} <span className="text-muted-foreground">{localDigits(count)} / {localDigits(MAX_VEHICLE_PHOTOS)}</span>
        </CardTitle>
        {canUpload && (
          <Button variant="outline" size="sm" onClick={() => setAddOpen(true)} disabled={atCap}>
            <Plus className="mr-1.5 h-4 w-4" /> {t('Add photo')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">{t('No vehicle photos uploaded.')}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {vehiclePhotos.map((photo, i) => (
              <div
                key={photo.processUploadPhotoId ?? photo.imageName}
                className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted/30 transition hover:ring-2 hover:ring-primary"
              >
                <button
                  type="button"
                  onClick={() => openGallery(i)}
                  className="block h-full w-full cursor-pointer"
                  aria-label={t('View {name}', { name: photo.category || t('vehicle photo') })}
                >
                  {isPdfUrl(photo.photoUrl) ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                      <FileText className="h-8 w-8" />
                      <span className="text-[11px] font-medium">PDF</span>
                    </div>
                  ) : (
                    <img
                      src={toAppImageUrl(photo.photoUrl)}
                      alt={photo.category || t('Vehicle photo')}
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                      loading="lazy"
                    />
                  )}
                  {photo.category && (
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5 text-left text-xs font-medium text-white">
                      {photo.category}
                    </span>
                  )}
                </button>

                {/* Persistent profile-photo badge — always visible (even to non-editors) so viewers
                    can tell which photo is the vehicle's profile picture. */}
                {photo.isStarred && (
                  <span
                    className="pointer-events-none absolute left-1 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-md bg-card/90 shadow-sm"
                    aria-label={t('Profile photo')}
                    title={t('Profile photo')}
                  >
                    <Star className="h-3.5 w-3.5 fill-current text-warning" />
                  </span>
                )}

                {Boolean(photo.processUploadPhotoId) && ((canSetProfile && !photo.isStarred) || canDelete) && (
                  <div className="absolute right-1 top-1 z-10 flex gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                    {/* Only NON-starred tiles get a star toggle — the starred tile already shows the
                        persistent badge (top-left), so it never renders a second star here. */}
                    {canSetProfile && !photo.isStarred && (
                      <button
                        type="button"
                        onClick={() => setStarredMutation.mutate(photo.processUploadPhotoId)}
                        disabled={setStarredMutation.isPending}
                        aria-label={t('Set as profile photo')}
                        title={t('Set as profile photo')}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-card/90 shadow-sm transition hover:bg-card cursor-pointer disabled:opacity-50"
                      >
                        <Star className="h-3.5 w-3.5 text-warning" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(photo)}
                        aria-label={t('Delete vehicle photo')}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-card/90 shadow-sm transition hover:bg-card cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {canUpload && atCap && (
          <p className="mt-3 text-xs text-muted-foreground">{t('Maximum of {count} vehicle photos reached.', { count: MAX_VEHICLE_PHOTOS })}</p>
        )}
      </CardContent>

      <PhotoGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        photos={vehiclePhotos}
        index={galleryIndex}
        onIndexChange={setGalleryIndex}
      />

      {(canUpload || canDelete) && (
        <>
          <UploadFileDialog
            open={addOpen}
            onOpenChange={setAddOpen}
            title={t('Add vehicle photo')}
            description={t('Name the photo and upload it (max {count} per vehicle).', { count: MAX_VEHICLE_PHOTOS })}
            withName
            nameLabel={t('Photo name')}
            namePlaceholder={t('e.g. Front side, Back side, Left, Right, Engine')}
            submitLabel={t('Add photo')}
            submitting={createMutation.isPending}
            onSubmit={(file, name) => createMutation.mutate({ file, name })}
          />

          <ConfirmModal
            open={Boolean(deleteTarget)}
            onOpenChange={(next) => !next && setDeleteTarget(null)}
            title={t('Delete vehicle photo')}
            description={t('“{name}” moves to the Bin. You can restore it from the Bin tab for {days} days, then it is deleted for good.', {
              name: deleteTarget?.category ?? '',
              days: 7,
            })}
            confirmLabel={t('Delete')}
            variant="destructive"
            onConfirm={() => deleteMutation.mutate(deleteTarget.processUploadPhotoId)}
            loading={deleteMutation.isPending}
          />
        </>
      )}
    </Card>
  )
}
