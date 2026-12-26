import type { Testimonial } from '@/types';

/** Reviews added in Admin → Content. The section is left out when there are none. */
export default function Testimonials({ testimonials }: { testimonials: Testimonial[] }) {
  if (!testimonials.length) return null;
  const few = testimonials.length < 3;
  return (
    <section id="testimonials" className="lp-section" style={{ background: 'var(--lp-stage)' }}>
      <div className="lp-wrap">
        <h2 className="lp-h2 max-w-[18ch]">What creators say</h2>
        <div className={`mt-12 gap-x-12 ${few ? 'grid md:grid-cols-2' : 'columns-1 md:columns-2 lg:columns-3'}`}>
          {testimonials.map((t) => (
            <figure key={t.id} className="mb-10 break-inside-avoid border-t pt-6" style={{ borderColor: 'var(--lp-line)' }}>
              <blockquote className="text-xl leading-relaxed">{t.text}</blockquote>
              <figcaption className="mt-5 flex items-center gap-3">
                {t.avatarUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={t.avatarUrl} alt="" loading="lazy" className="h-11 w-11 rounded-full object-cover" />
                  : <span className="grid h-11 w-11 place-items-center rounded-full font-semibold" style={{ background: 'var(--card)', border: '1px solid var(--lp-line)' }}>{t.name.charAt(0)}</span>}
                <span><span className="block font-semibold leading-tight">{t.name}</span>{t.handle && <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>{t.handle}</span>}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
