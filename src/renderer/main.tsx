import React from 'react'
import ReactDOM from 'react-dom/client'
import '@radix-ui/themes/styles.css'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import { ThemeProvider } from './lib/theme/ThemeProvider'
import './lib/monaco'
import { UpdateProvider } from './contexts/UpdateContext'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <UpdateProvider>
        <App />
      </UpdateProvider>
    </ThemeProvider>
  </React.StrictMode>
)
