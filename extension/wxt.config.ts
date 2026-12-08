import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    css: {
      postcss: {
        plugins: [],
      },
    },
  }),
  manifest: {
    name: 'Professor Sync — SIAGE & iEscolar',
    version: '1.1.0',
    description: 'Central de planejamento, registro de aulas, frequência rápida e assistente de IA para professores do SIAGE PB e iEscolar Online.',
    permissions: ['storage', 'activeTab'],
    host_permissions: [
      '*://professor.see.pb.gov.br/*',
      'https://api.esaber-professor.see.pb.gov.br/*',
      '*://*.iescolaronline.com.br/*',
      '*://iescolaronline.com.br/*',
    ],
    action: {
      default_title: 'Abrir Professor Sync',
    },
  },
});

