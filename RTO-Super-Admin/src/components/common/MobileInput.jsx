import * as React from 'react'
import { Input } from '@/components/ui/input'
import { normalizeMobile } from '@/lib/inputMasks'
import { cn } from '@/lib/utils'

/**
 * Mobile number box: only digits can be typed, at most 10. A pasted `+91 98765 43210` becomes
 * `9876543210`. Browser autofill is on (`tel-national`) unless the form passes `autoComplete`. A plain
 * `Input` otherwise — works with react-hook-form `register(...)` (uncontrolled) and with `value` +
 * `onChange` (controlled); `onChange` gets the event with the cleaned value. Validate with
 * `mobileField` / `optionalMobileField` from `@/lib/inputMasks`.
 */
const MobileInput = React.forwardRef(
  ({ onChange, className, placeholder = '9876543210', autoComplete = 'tel-national', ...props }, ref) => {
    const handleChange = (event) => {
      const cleaned = normalizeMobile(event.target.value)
      if (cleaned !== event.target.value) event.target.value = cleaned
      onChange?.(event)
    }
    return (
      <Input
        ref={ref}
        placeholder={placeholder}
        {...props}
        type="tel"
        inputMode="numeric"
        autoComplete={autoComplete}
        onChange={handleChange}
        className={cn('tabular-nums', className)}
      />
    )
  }
)
MobileInput.displayName = 'MobileInput'

export { MobileInput }
