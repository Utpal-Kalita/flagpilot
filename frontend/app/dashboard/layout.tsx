// The original console (flag creation, staged rollout approvals, GitHub tools)
// keeps its own stylesheet set so it continues to work alongside the new UI.
export default function LegacyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-type="software" data-tone="dark" data-radius="sharp" data-buttons="arrow">
      <link rel="stylesheet" href="/assets/system.css" precedence="default" />
      <link rel="stylesheet" href="/assets/ui/cards.css" precedence="default" />
      <link rel="stylesheet" href="/assets/layout/layout.css" precedence="default" />
      {children}
    </div>
  );
}
