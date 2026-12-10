import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { SLICEHOUSE_API_ORIGIN } = loadEnv(mode, process.cwd(), 'SLICEHOUSE_')
  const proxy = { '/api': SLICEHOUSE_API_ORIGIN || 'http://127.0.0.1:8091' }
  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
  }
})
