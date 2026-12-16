import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Root from './Root.jsx'
import { applySettings, loadSettings } from './lib/settings.js'
import './index.css'

// Before anything draws, so a saved theme or text size never flashes.
applySettings(loadSettings())

// GitHub Pages can't send the header that stops other sites from framing this page and
// tricking someone into tapping Approve, so refuse to run inside a frame.
const framed = window.top !== window.self
createRoot(document.getElementById('root')).render(
  <StrictMode>{framed ? <p className="wrap loading">Please open this page in its own tab.</p> : <Root />}</StrictMode>,
)
