import { Languages } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LANGUAGES, getLanguage, setLanguage, t } from '@/i18n'
import { cn } from '@/lib/utils'

/**
 * App language dropdown (English / ગુજરાતી). The choice is saved in this browser and the page reloads
 * in the new language (see src/i18n/README.md).
 *
 * @param {object} props
 * @param {string} [props.className] - Extra classes for the trigger (e.g. a width).
 */
export function LanguageSelect({ className }) {
  return (
    <Select value={getLanguage()} onValueChange={setLanguage}>
      <SelectTrigger
        aria-label={t('Language')}
        className={cn('h-9 w-auto gap-1.5 border-border bg-card/60 px-2.5', className)}
      >
        <Languages className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {LANGUAGES.map((lang) => (
          <SelectItem key={lang.code} value={lang.code} lang={lang.code}>
            {lang.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
