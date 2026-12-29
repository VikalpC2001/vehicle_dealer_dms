import { Moon } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { LanguageSelect } from '@/components/common/LanguageSelect'
import { useTheme } from '@/context/ThemeContext'
import { t } from '@/i18n'

/** Settings → Appearance: app language and light/dark theme (both saved in this browser). */
export function AppearancePanel() {
  const { isDark, setTheme } = useTheme()

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle className="text-base">{t('Appearance')}</CardTitle>
        <CardDescription>{t('These choices are saved in this browser.')}</CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        <div className="flex items-center justify-between gap-4 pb-4">
          <div>
            <p className="font-medium">{t('Language')}</p>
            <p className="text-sm text-muted-foreground">{t('The page reloads in the language you pick.')}</p>
          </div>
          <LanguageSelect />
        </div>
        <div className="flex items-center justify-between gap-4 pt-4">
          <div>
            <Label htmlFor="dark-mode" className="flex items-center gap-2 font-medium">
              <Moon className="h-4 w-4" /> {t('Dark mode')}
            </Label>
            <p className="text-sm text-muted-foreground">{t('Use a dark background that is easier on the eyes at night.')}</p>
          </div>
          <Switch id="dark-mode" checked={isDark} onCheckedChange={(on) => setTheme(on ? 'dark' : 'light')} />
        </div>
      </CardContent>
    </Card>
  )
}
