import { LanguageSelect } from '@/components/common/LanguageSelect'

export default {
  title: 'Common/LanguageSelect',
  component: LanguageSelect,
  parameters: {
    docs: {
      description: {
        component:
          'App language dropdown (English / ગુજરાતી) shown in the top bar and on the login pages. Picking a language saves it in this browser and reloads the page.',
      },
    },
  },
}

export const Default = {}

export const Wide = { args: { className: 'w-40' } }
