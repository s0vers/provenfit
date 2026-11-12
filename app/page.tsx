export default function Home() {
  return (
    <main className="grid min-h-dvh place-items-center p-2.5">
      <div className="flex items-center gap-3 rounded-pane bg-pane px-6 py-5 shadow-raised">
        <span className="grid size-9 place-items-center rounded-xl bg-proof text-white">
          <svg
            viewBox="0 0 20 20"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4.5 10.5l3.8 3.8L15.5 6.5" />
          </svg>
        </span>
        <h1 className="text-lg font-semibold tracking-tight">Provenfit</h1>
      </div>
    </main>
  )
}
