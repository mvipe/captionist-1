import { Shot } from './Hero';

const EXPORTS: Array<[string, string]> = [
  ['Finished video', 'MP4 up to 4K, captions burned in'],
  ['Transparent captions', 'ProRes 4444 for Premiere, After Effects, Resolve and Final Cut'],
  ['Green or blue screen', 'For editors that cannot read transparency'],
  ['Subtitles', 'SRT and VTT'],
  ['Transcript', 'Word, text and Markdown'],
];

/** What you do after the captions arrive. Every picture is the real app. */
export default function Features() {
  return (
    <section id="features" className="lp-section">
      <div className="lp-wrap space-y-[clamp(4rem,9vw,7.5rem)]">
        <Row title="Fix a word without breaking the timing" flip={false} shot={<Shot name="words" w={1000} h={720} alt="A caption line open for editing, with a menu to emphasize, animate, split or send a word behind the person" />}>
          Click any word to change it, highlight it, animate it on its own or place it behind the person. The rest of the line stays in sync with the voice.
        </Row>
        <Row title="Bring your own animations" flip shot={<Shot name="import" w={1000} h={720} alt="The import dialog showing a preview of an animation preset" />}>
          Drop in a Premiere Pro preset, a Lottie file or keyframes copied from After Effects, preview it on your captions and reuse it on every video.
        </Row>
        <div className="grid items-start gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h3 className="lp-h3">Export for wherever you finish the edit</h3>
            <p className="lp-lead mt-4 max-w-[30rem]">Post straight from YesEditor, or take only the captions into your own timeline.</p>
          </div>
          <dl className="border-t" style={{ borderColor: 'var(--lp-line)' }}>
            {EXPORTS.map(([k, v]) => (
              <div key={k} className="grid gap-1 border-b py-4 sm:grid-cols-[13rem_1fr] sm:gap-6" style={{ borderColor: 'var(--lp-line)' }}>
                <dt className="text-lg font-semibold">{k}</dt><dd className="text-lg" style={{ color: 'var(--text-muted)' }}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function Row({ title, children, shot, flip }: { title: string; children: React.ReactNode; shot: React.ReactNode; flip: boolean }) {
  return (
    <div className={`grid items-center gap-8 lg:gap-16 ${flip ? 'lg:grid-cols-[7fr_5fr]' : 'lg:grid-cols-[5fr_7fr]'}`}>
      <div className={flip ? 'lg:order-2' : ''}>
        <h3 className="lp-h3">{title}</h3>
        <p className="lp-lead mt-4 max-w-[30rem]">{children}</p>
      </div>
      {shot}
    </div>
  );
}
