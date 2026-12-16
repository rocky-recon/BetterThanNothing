/** A button, not a #link: the part after # is how this app picks the page and finds a quote. */
export default function SkipLink() {
  return (
    <button type="button" className="button skip no-print" onClick={() => document.querySelector('main').focus()}>
      Skip to the page
    </button>
  )
}
