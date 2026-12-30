import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Plus, Pencil, Trash2, Link2, Unlink, Loader2, Building2, Car } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { placeholderDealerService } from '@/services/placeholderDealerService'
import { dealerService } from '@/services/dealerService'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

export default function AgentDealers() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // Each button follows its `dealers` permission; "Vehicles" needs the vehicle list.
  const { can } = useAccess()
  const canCreate = can('dealers', 'create')
  const canRename = can('dealers', 'update')
  const canDelete = can('dealers', 'delete')
  const canConnect = can('dealers', 'connect')
  const canOpenVehicles = can('vehicles', 'list')

  const { data: placeholders = [], isLoading } = useQuery({
    queryKey: ['placeholder-dealers'],
    queryFn: () => placeholderDealerService.getAll(),
  })

  const [addOpen, setAddOpen] = useState(false)
  const [addFirmName, setAddFirmName] = useState('')
  const [renameTarget, setRenameTarget] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [connectTarget, setConnectTarget] = useState(null)
  const [connectDealerId, setConnectDealerId] = useState('')

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['placeholder-dealers'] })

  const createMutation = useMutation({
    mutationFn: () => placeholderDealerService.create({ firmName: addFirmName.trim() }),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Placeholder added'), variant: 'success' })
      setAddOpen(false)
      setAddFirmName('')
    },
    onError: (err) => toast({ title: t('Could not add placeholder'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const renameMutation = useMutation({
    mutationFn: () => placeholderDealerService.update(renameTarget.dealerId, { firmName: renameValue.trim() }),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Placeholder renamed'), variant: 'success' })
      setRenameTarget(null)
      setRenameValue('')
    },
    onError: (err) => toast({ title: t('Could not rename'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: () => placeholderDealerService.remove(deleteTarget.dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Placeholder removed'), variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (err) => toast({ title: t('Could not remove'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const connectMutation = useMutation({
    mutationFn: () => placeholderDealerService.connect(connectTarget.dealerId, connectDealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Connected to dealer'), variant: 'success' })
      setConnectTarget(null)
      setConnectDealerId('')
    },
    onError: (err) => toast({ title: t('Could not connect'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const disconnectMutation = useMutation({
    mutationFn: (id) => placeholderDealerService.disconnect(id),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Disconnected'), variant: 'success' })
    },
    onError: (err) => toast({ title: t('Could not disconnect'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"
      >
        <div>
          <h1 className="text-3xl font-bold">{t('Dealers')}</h1>
          <p className="text-muted-foreground mt-1">
            {t('Placeholder dealers for firms not yet on the platform. Connect one to a real dealer when they join.')}
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => { setAddFirmName(''); setAddOpen(true) }}>
            <Plus className="mr-2 h-4 w-4" /> {t('Add placeholder')}
          </Button>
        )}
      </motion.div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('Placeholder Dealers')}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : placeholders.length === 0 ? (
            <EmptyState
              title={t('No placeholder dealers yet')}
              description={t('Add a placeholder for a dealer who hasn\'t joined the platform yet.')}
            />
          ) : (
            <div className="divide-y divide-border">
              {placeholders.map((ph) => {
                const connectedName = ph.connectedDealer?.firmName ?? ph.connectedDealer?.dealerName
                return (
                  <div key={ph.dealerId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{ph.firmName}</p>
                        {ph.dealerName && (
                          <p className="truncate text-xs text-muted-foreground">{ph.dealerName}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {canOpenVehicles && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            navigate(`/agent/dealers/${ph.dealerId}/vehicles`, {
                              state: { dealerName: ph.firmName },
                            })
                          }
                        >
                          <Car className="mr-1.5 h-4 w-4" /> {t('Vehicles')}
                        </Button>
                      )}
                      {ph.connectedDealerId ? (
                        <>
                          <Badge variant="success">
                            {connectedName != null
                              ? t('Connected → {name}', { name: connectedName })
                              : t('Connected → dealer')}
                          </Badge>
                          {canConnect && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => disconnectMutation.mutate(ph.dealerId)}
                              disabled={disconnectMutation.isPending}
                            >
                              <Unlink className="mr-1.5 h-4 w-4" /> {t('Disconnect')}
                            </Button>
                          )}
                        </>
                      ) : (
                        canConnect && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => { setConnectDealerId(''); setConnectTarget(ph) }}
                          >
                            <Link2 className="mr-1.5 h-4 w-4" /> {t('Connect')}
                          </Button>
                        )
                      )}
                      {canRename && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => { setRenameValue(ph.firmName ?? ''); setRenameTarget(ph) }}
                          aria-label={t('Rename placeholder')}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteTarget(ph)}
                          aria-label={t('Delete placeholder')}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add placeholder */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Add placeholder dealer')}</DialogTitle>
            <DialogDescription>{t('A local stand-in for a dealer who hasn\'t joined the platform yet.')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (addFirmName.trim()) createMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="firmName">{t('Firm name')}</Label>
              <Input id="firmName" value={addFirmName} onChange={(e) => setAddFirmName(e.target.value)} placeholder={t('Firm name')} />
            </div>
            <Button type="submit" className="w-full" disabled={!addFirmName.trim() || createMutation.isPending}>
              {createMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Adding…')}</> : t('Add placeholder')}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename placeholder */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={() => setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Rename placeholder')}</DialogTitle>
            <DialogDescription>{t('Update the firm name for this placeholder dealer.')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (renameValue.trim()) renameMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="renameFirmName">{t('Firm name')}</Label>
              <Input id="renameFirmName" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} placeholder={t('Firm name')} />
            </div>
            <Button type="submit" className="w-full" disabled={!renameValue.trim() || renameMutation.isPending}>
              {renameMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}</> : t('Save changes')}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Connect to real dealer */}
      <ConnectDialog
        target={connectTarget}
        onOpenChange={() => setConnectTarget(null)}
        value={connectDealerId}
        onValueChange={setConnectDealerId}
        onConfirm={() => connectMutation.mutate()}
        loading={connectMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete placeholder dealer')}
        description={deleteTarget?.firmName != null
          ? t('Remove {name}? This is blocked if it still has processes.', { name: deleteTarget.firmName })
          : t('Remove this placeholder? This is blocked if it still has processes.')}
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
      />
    </div>
  )
}

function ConnectDialog({ target, onOpenChange, value, onValueChange, onConfirm, loading }) {
  const { data, isLoading } = useQuery({
    queryKey: ['dealers', 'connectable'],
    queryFn: () => dealerService.getAll({ page: 1, limit: 100 }),
    enabled: Boolean(target),
  })

  const options = useMemo(
    () => (data?.dealers ?? []).filter((d) => !d.isPlaceholder && d.isSubscribe === true),
    [data]
  )

  return (
    <Dialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Connect to a real dealer')}</DialogTitle>
          <DialogDescription>
            {target?.firmName != null
              ? t('Link {name} to a subscribed dealer so your records merge with theirs.', { name: target.firmName })
              : t('Link this placeholder to a subscribed dealer so your records merge with theirs.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="realDealer">{t('Subscribed dealer')}</Label>
          {isLoading ? (
            <Skeleton className="h-9 w-full rounded-md" />
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('No subscribed dealers available to connect.')}</p>
          ) : (
            <Select value={value ?? ''} onValueChange={onValueChange}>
              <SelectTrigger id="realDealer">
                <SelectValue placeholder={t('Select a dealer')} />
              </SelectTrigger>
              <SelectContent>
                {options.map((d) => (
                  <SelectItem key={d.dealerId} value={String(d.dealerId)}>
                    {d.firmName} {d.dealerName ? `(${d.dealerName})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {t('Cancel')}
          </Button>
          <Button onClick={onConfirm} disabled={!value || loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Connecting…')}</> : t('Connect')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
