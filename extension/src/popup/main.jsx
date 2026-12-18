import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import '../extension.css'
import PopupApp from './PopupApp'

createRoot(document.getElementById('root')).render(<PopupApp />)
