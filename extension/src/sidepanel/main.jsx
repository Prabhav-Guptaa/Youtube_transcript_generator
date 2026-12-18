import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import '../extension.css'
import SidePanelApp from './SidePanelApp'

createRoot(document.getElementById('root')).render(<SidePanelApp />)
