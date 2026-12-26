import { createRouter, createWebHashHistory } from 'vue-router'
import { session } from '@/stores/session'
import HomeView from '@/views/public/HomeView.vue'

export const router = createRouter({
  // 后端只在 `/` 返回页面，且 /admin/* 是 API 前缀，必须用 hash 路由
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/send', name: 'send', component: HomeView, props: { initial: 'send' } },
    { path: '/collect', name: 'collect', component: () => import('@/views/public/CollectCreateView.vue') },
    { path: '/drop/:code', name: 'drop', component: () => import('@/views/public/DropBoxView.vue') },
    { path: '/box/:token', name: 'box', component: () => import('@/views/public/CollectManageView.vue') },
    { path: '/admin/login', name: 'login', component: () => import('@/views/admin/LoginView.vue') },
    {
      path: '/admin',
      component: () => import('@/views/admin/AdminShell.vue'),
      meta: { auth: true },
      children: [
        { path: '', redirect: { name: 'overview' } },
        { path: 'overview', name: 'overview', component: () => import('@/views/admin/OverviewView.vue') },
        { path: 'files', name: 'files', component: () => import('@/views/admin/FilesView.vue') },
        { path: 'local', name: 'local', component: () => import('@/views/admin/LocalView.vue') },
        { path: 'activity', name: 'activity', component: () => import('@/views/admin/ActivityView.vue') },
        { path: 'settings/:section?', name: 'settings', component: () => import('@/views/admin/SettingsView.vue') },
      ],
    },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach((to) => {
  if (to.matched.some((r) => r.meta.auth) && !session.active) {
    return { name: 'login', query: { next: to.fullPath } }
  }
  if (to.name === 'login' && session.active) return { name: 'overview' }
})
