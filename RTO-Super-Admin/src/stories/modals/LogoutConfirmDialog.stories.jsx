import { useState } from 'react'
import { LogoutConfirmDialog } from '@/components/modals/LogoutConfirmDialog'
import { LogoutIllustration } from '@/components/common/LogoutIllustration'
import { Button } from '@/components/ui/button'

const meta = { title: 'Modals/LogoutConfirmDialog', tags: ['autodocs'] }
export default meta

export const Default = {
  render: function Render() {
    const [open, setOpen] = useState(true)
    return (
      <>
        <Button onClick={() => setOpen(true)}>Logout</Button>
        <LogoutConfirmDialog
          open={open}
          onOpenChange={setOpen}
          onConfirm={() => setOpen(false)}
          email="owner@shreemotors.in"
        />
      </>
    )
  },
}

export const WithoutEmail = {
  render: function Render() {
    const [open, setOpen] = useState(true)
    return <LogoutConfirmDialog open={open} onOpenChange={setOpen} onConfirm={() => setOpen(false)} />
  },
}

export const Illustration = {
  render: () => (
    <div className="flex gap-6">
      <LogoutIllustration className="h-24" />
      <LogoutIllustration className="h-40" />
    </div>
  ),
}
