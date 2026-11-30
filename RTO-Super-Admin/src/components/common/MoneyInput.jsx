import * as React from 'react'
import { Input } from '@/components/ui/input'
import { sanitizeMoneyWithMax } from '@/lib/inputMasks'
import { cn } from '@/lib/utils'

/**
 * Money box: a plain text box (no number spinner, no scroll-wheel changes) where only digits and one
 * dot with up to 2 decimals can be typed. With `max`, typing past the limit stops at the limit. Works
 * with react-hook-form `register(...)` and with `value` + `onChange`; `onChange` gets the event with the
 * cleaned value.
 *
 * @param {object} props
 * @param {number} [props.max] - Highest amount allowed (e.g. what is still pending).
 */
const MoneyInput = React.forwardRef(({ onChange, max, className, placeholder = '0', ...props }, ref) => {
  const handleChange = (event) => {
    const cleaned = sanitizeMoneyWithMax(event.target.value, max)
    if (cleaned !== event.target.value) event.target.value = cleaned
    onChange?.(event)
  }
  return (
    <Input
      ref={ref}
      placeholder={placeholder}
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      onChange={handleChange}
      className={cn('tabular-nums', className)}
    />
  )
})
MoneyInput.displayName = 'MoneyInput'

export { MoneyInput }
