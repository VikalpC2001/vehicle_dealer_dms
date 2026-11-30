import { useCallback, useEffect, useState } from 'react'

/** Seconds the user waits before asking for another verification code. */
export const RESEND_COOLDOWN_SECONDS = 30

/**
 * Countdown for a "Resend code" link. It starts when the screen opens (a code was just sent) and
 * again on `restart()` after each successful resend. It counts against an end time, so a phone that
 * slows timers in the background (while the user checks their email) still shows the right seconds.
 *
 * @param {number} [seconds]
 * @returns {{ secondsLeft: number, canResend: boolean, restart: () => void }}
 */
export function useResendCooldown(seconds = RESEND_COOLDOWN_SECONDS) {
  const [endAt, setEndAt] = useState(() => Date.now() + seconds * 1000)
  const [secondsLeft, setSecondsLeft] = useState(seconds)

  useEffect(() => {
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [endAt])

  const restart = useCallback(() => {
    setEndAt(Date.now() + seconds * 1000)
    setSecondsLeft(seconds)
  }, [seconds])

  return { secondsLeft, canResend: secondsLeft === 0, restart }
}
