import { useState } from 'react'
import { Label } from '@/components/ui/label'
import { MobileInput } from '@/components/common/MobileInput'
import { MoneyInput } from '@/components/common/MoneyInput'

const meta = { title: 'Common/MobileInput & MoneyInput', component: MobileInput, tags: ['autodocs'], parameters: { layout: 'padded' } }
export default meta

/** Only digits, at most 10; try pasting "+91 98765 43210". */
export const Mobile = {
  render: function Render() {
    const [value, setValue] = useState('')
    return (
      <div className="w-72 space-y-2">
        <Label htmlFor="story-mobile">Mobile number</Label>
        <MobileInput id="story-mobile" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
    )
  },
}

/** Digits and up to 2 decimals; stops at the 5,000 limit. */
export const MoneyWithLimit = {
  render: function Render() {
    const [value, setValue] = useState('')
    return (
      <div className="w-72 space-y-2">
        <Label htmlFor="story-money">Paid now (₹)</Label>
        <MoneyInput id="story-money" max={5000} value={value} onChange={(e) => setValue(e.target.value)} />
        <p className="text-xs text-muted-foreground">Up to ₹5,000</p>
      </div>
    )
  },
}
