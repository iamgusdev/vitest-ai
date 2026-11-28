import { createApp } from 'vue'
import { createWebHashHistory } from 'vue-router'
import App from './App.vue'
import { createAppRouter } from './router'
import 'element-plus/dist/index.css'
import './style.css'

createApp(App)
  .use(createAppRouter(createWebHashHistory()))
  .mount('#app')
