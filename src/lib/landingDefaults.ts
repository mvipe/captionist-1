import type { Testimonial, Creator } from '@/types';

/**
 * Reviews and creators are only ever shown when they are real: add them in
 * Admin → Content. With none there, the section (and its menu link) is hidden.
 */
export const DEFAULT_TESTIMONIALS: Testimonial[] = [];
export const DEFAULT_CREATORS: Creator[] = [];

/**
 * Social proof under the main heading. Leave null until you can back the number
 * up, for example { users: '1,200', rating: '4.8', source: 'Google' }.
 */
export const SOCIAL_PROOF: { users?: string; rating?: string; source?: string } | null = null;

/** Contact details used by the footer and the Help page. */
export const SUPPORT_EMAIL = 'support@captionist.app';
/** WhatsApp number with country code, digits only. The chat link is hidden while this is empty. */
export const SUPPORT_WHATSAPP = '';
export const SOCIAL_LINKS = [
  { label: 'Instagram', href: 'https://instagram.com/yeseditor' },
  { label: 'LinkedIn', href: 'https://linkedin.com/company/yeseditor' },
];

/**
 * Landing "Select your Language" demo videos.
 *
 * `single` = one clip (no Native/Roman toggle). Otherwise `native` + `roman`.
 * These paths are the bundled fallbacks that ship in /public/videos. An admin can
 * override any of them, or add a whole new language, from the panel
 * (Content → Landing Videos, section = "language"); getLandingContent() overlays
 * the admin entries on top of these. Only languages that actually have a video
 * appear on the landing page.
 */
export interface DemoLanguage {
  name: string;
  native?: string;
  roman?: string;
  single?: string;
}

export const DEMO_LANGUAGES: DemoLanguage[] = [
  { name: 'Hindi', native: '/videos/hindi-landing-native.mp4', roman: '/videos/hindi-landing-roman.mp4' },
  { name: 'English', single: '/videos/english-landing.mp4' },
  { name: 'Urdu', native: '/videos/urdu-landing-native.mp4', roman: '/videos/urdu-landing-roman.mp4' },
  { name: 'Punjabi', native: '/videos/punjabi-landing-native.mp4', roman: '/videos/punjabi-landing-roman.mp4' },
  { name: 'Gujarati', native: '/videos/gujarati-landing-native.mp4', roman: '/videos/gujarati-landing-roman.mp4' },
  { name: 'Marathi', native: '/videos/marathi-landing-native.mp4', roman: '/videos/marathi-landing-roman.mp4' },
  { name: 'Bengali', single: '/videos/bengali-landing.mp4' },
  { name: 'Nepali', native: '/videos/nepali-landing-native.mp4', roman: '/videos/nepali-landing-roman.mp4' },
  { name: 'Tamil', native: '/videos/tamil-landing-native.mp4', roman: '/videos/tamil-landing-roman.mp4' },
];

/** Light, silent copy and still image for the clips bundled in /public/videos. */
export function previewOf(url: string): { src: string; poster?: string } {
  const m = /^\/videos\/([\w-]+)\.mp4$/.exec(url);
  return m && BUNDLED.has(url) ? { src: `/videos/preview/${m[1]}.mp4`, poster: `/videos/preview/${m[1]}.jpg` } : { src: url };
}
const BUNDLED = new Set(DEMO_LANGUAGES.flatMap((l) => [l.native, l.single]).filter(Boolean) as string[]);

export const FAQ_ITEMS = [
  {
    q: 'How accurate is the transcription?',
    a: 'It depends on the recording. Clear speech in the major Indian languages comes out close to final; background noise, crosstalk and rare names need a quick check. You can add names and brand words before captioning, and fix any word in the editor without losing its timing.',
  },
  {
    q: 'Is it possible to edit the transcription?',
    a: 'Yes. Every word and segment is fully editable in the caption editor, including timing, text, styling and templates.',
  },
  {
    q: 'What are the rendering options?',
    a: 'You can export burned-in captions, an SRT file, or a transparent ProRes 4444 file for Premiere Pro, After Effects, Final Cut and DaVinci Resolve. You can also export green or blue screen captions, and transcripts in Word, text or Markdown.',
  },
  {
    q: 'What is available in the Free plan?',
    a: 'The Free plan includes all languages, 5 minutes of transcription, 5 GB storage and basic templates so you can try YesEditor end-to-end.',
  },
  {
    q: 'Can we edit the pre-built Templates?',
    a: 'Absolutely. Every pre-built template is fully customizable — fonts, colors, animation, position and size.',
  },
  {
    q: 'How is the payment processed?',
    a: 'Payments are processed securely through Razorpay. We never store your card details.',
  },
];
