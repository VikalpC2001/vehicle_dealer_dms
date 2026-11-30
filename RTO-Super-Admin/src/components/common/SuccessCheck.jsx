import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'

/**
 * Animated green check with a soft pulse — the "done" moment at the end of a flow (e.g. marking a
 * vehicle Sold). Pure decoration (`aria-hidden`); put the message in text next to it.
 */
export function SuccessCheck() {
  const reduce = useReducedMotion()
  return (
    <div className="relative flex h-20 w-20 items-center justify-center" aria-hidden="true">
      {!reduce && (
        <motion.span
          className="absolute inset-0 rounded-full bg-success/20"
          initial={{ scale: 0.4, opacity: 0.7 }}
          animate={{ scale: 1.6, opacity: 0 }}
          transition={{ duration: 0.9, ease: 'easeOut', repeat: Infinity, repeatDelay: 0.4 }}
        />
      )}
      <motion.div
        className="flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-success"
        initial={reduce ? false : { scale: 0, rotate: -25 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 16 }}
      >
        <Check className="h-8 w-8" strokeWidth={3} />
      </motion.div>
    </div>
  )
}
