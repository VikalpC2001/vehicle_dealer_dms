import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import { t } from '@/i18n'

export function Toaster() {
  const { toasts, dismiss } = useToast()
  // A toast that is sliding out is still the top Escape layer until it unmounts. It passes the key on
  // to the newest toast that is still open, so an Escape pressed during the exit is not lost.
  const closeNewestOpen = () => {
    const next = toasts.find((item) => item.open)
    if (next) dismiss(next.id)
  }
  return (
    // Radix's own screen-reader labels ("Notification", "Notifications (F8)") in the current language.
    <ToastProvider label={t('Notification')}>
      {/* t() here is a fallback: a fixed English title/description that has a Gujarati entry shows in
          Gujarati even when the caller did not wrap it (non-strings pass through unchanged). */}
      {toasts.map(({ id, title, description, action, ...props }) => (
        <Toast key={id} {...props} onEscapeKeyDown={props.open ? props.onEscapeKeyDown : closeNewestOpen}>
          <div className="grid gap-1">
            {title && <ToastTitle>{t(title)}</ToastTitle>}
            {description && <ToastDescription>{t(description)}</ToastDescription>}
          </div>
          {action}
          <ToastClose />
        </Toast>
      ))}
      <ToastViewport label={t('Notifications ({hotkey})')} />
    </ToastProvider>
  )
}
