import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import '../extension.css'
import DashboardApp from './DashboardApp'

createRoot(document.getElementById('root')).render(<DashboardApp />)
