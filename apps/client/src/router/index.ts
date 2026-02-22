import { createRouter, createWebHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'events',
      component: () => import('../views/EventStreamView.vue'),
    },
    {
      path: '/sessions',
      name: 'sessions',
      component: () => import('../views/SessionsListView.vue'),
    },
    {
      path: '/sessions/:id',
      name: 'session-detail',
      component: () => import('../views/SessionDetailView.vue'),
    },
    {
      path: '/costs',
      name: 'costs',
      component: () => import('../views/CostDashboardView.vue'),
    },
    {
      path: '/models',
      name: 'models',
      component: () => import('../views/ModelAnalyticsView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: {
        template: `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;gap:1rem;color:var(--text-muted)">
          <h2 style="font-size:1.25rem;font-weight:700;color:var(--text-primary)">Page Not Found</h2>
          <p>The page you are looking for does not exist.</p>
          <a href="/" style="color:var(--accent-indigo);text-decoration:none">Back to Events</a>
        </div>`
      }
    },
  ],
})
