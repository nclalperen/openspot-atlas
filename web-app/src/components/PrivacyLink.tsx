import { LINKS } from '../config';
import { useI18n } from '../i18n';

/** Opens the policy at the reader's language. Both languages are in one file. */
export function PrivacyLink() {
  const { t, language } = useI18n();
  return (
    <a
      className="font-medium text-leaf underline"
      href={`${LINKS.privacyPolicy}#${language === 'tr' ? 'türkçe' : 'english'}`}
      target="_blank"
      rel="noreferrer"
    >
      {t('privacyPolicy')}
    </a>
  );
}
