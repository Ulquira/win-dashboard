import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ClipboardList, Wrench, GitCompare, Bot, Camera, LogOut, Shield } from 'lucide-react';
import {
  ViewMode, NavSection, KpiData, EvolutionPoint,
  RealOrder, PartnerRankItem, CalculatedMetrics, AuthUser
} from './types/dashboard';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { KpiCards } from './components/KpiCards';
import { OrderDetailDrawer } from './components/OrderDetailDrawer';
import { ChatAssistantDrawer } from './features/chat-assistant';
import { LoginView } from './views/LoginView';
import { apiFetch, API_BASE_URL, AUTH_TOKEN_KEY, AUTH_USER_KEY } from './config/api';

const TelegramSolicitudesView = lazy(() =>
  import('./features/telegram-solicitudes/TelegramSolicitudesView').then((m) => ({
    default: m.TelegramSolicitudesView,
  }))
);
const HomeView = lazy(() => import('./views/HomeView').then((m) => ({ default: m.HomeView })));
const ExecutiveView = lazy(() => import('./views/ExecutiveView').then((m) => ({ default: m.ExecutiveView })));
const OperationalView = lazy(() => import('./views/OperationalView').then((m) => ({ default: m.OperationalView })));
const OperationsDashboardView = lazy(() => import('./views/OperationsDashboardView').then((m) => ({ default: m.OperationsDashboardView })));
const TrackingView = lazy(() => import('./views/TrackingView').then((m) => ({ default: m.TrackingView })));
const OrdersView = lazy(() => import('./views/OrdersView').then((m) => ({ default: m.OrdersView })));
const UsersRolesView = lazy(() => import('./views/UsersRolesView').then((m) => ({ default: m.UsersRolesView })));
const CsatView = lazy(() => import('./views/CsatView').then((m) => ({ default: m.CsatView })));
const EfficiencyView = lazy(() => import('./views/EfficiencyView').then((m) => ({ default: m.EfficiencyView })));
const CohortComparisonView = lazy(() => import('./views/CohortComparisonView').then((m) => ({ default: m.CohortComparisonView })));
const AtcLlamadasView = lazy(() => import('./views/AtcLlamadasView').then((m) => ({ default: m.AtcLlamadasView })));
const OperacionTecnicosView = React.lazy(() =>
  import('./features/operacion-tecnicos').then((m) => ({ default: m.OperacionTecnicosView }))
);
const FotosTecnicosView = React.lazy(() =>
  import('./features/fotos-tecnicos').then((m) => ({ default: m.FotosTecnicosView }))
);

const VALID_NAVS: NavSection[] = [
  'Inicio',
  'Dashboard',
  'Órdenes',
  'Seguimiento',
  'Eficiencia',
  'Experiencia (CSAT)',
  'ATC Llamadas',
  'Fotos Técnicos',
  'Accesos',
];
// === SEGMENTO: REGISTRO DE SUBVISTAS DE DASHBOARD ===
const VALID_VIEWS: ViewMode[] = [
  'ejecutiva',
  'operativa',
  'operaciones',
  'tecnicos',
  'impacto',
  'bot_telegram',
];

const DEFAULT_SERVICES = [
  'INSTA - LIMA',
  'INSTA - PROV',
  'AVER - LIMA',
  'AVER - PROV',
  'POSTVENTA',
  'GARANTIA',
  'REITERADA',
];

const EMPTY_ARRAY: any[] = [];

export default function App() {
  // Estado de Autenticación y Permisos RBAC
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => {
    const saved = localStorage.getItem(AUTH_USER_KEY);
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (saved && token) {
      try {
        return JSON.parse(saved);
      } catch {
        return null;
      }
    }
    return null;
  });

  useEffect(() => {
    const onForceLogout = () => setAuthUser(null);
    window.addEventListener('win-auth-logout', onForceLogout);
    return () => window.removeEventListener('win-auth-logout', onForceLogout);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    sessionStorage.clear();
    setSelectedServices([]);
    setAuthUser(null);
  };

  const [activeNav, setActiveNav] = useState<NavSection>(() => {
    const params = new URLSearchParams(window.location.search);
    const rawNav = params.get('nav');
    if (rawNav === 'Solicitudes Telegram' || rawNav === 'Bot Telegram') return 'Dashboard';
    const fromUrl = rawNav as NavSection;
    if (fromUrl && VALID_NAVS.includes(fromUrl)) return fromUrl;
    const saved = localStorage.getItem('win_active_nav') as NavSection;
    return saved && VALID_NAVS.includes(saved) ? saved : 'Dashboard';
  });

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const params = new URLSearchParams(window.location.search);
    const rawNav = params.get('nav');
    if (rawNav === 'Solicitudes Telegram' || rawNav === 'Bot Telegram') return 'bot_telegram';
    const fromUrl = params.get('view') as ViewMode;
    if (fromUrl && VALID_VIEWS.includes(fromUrl)) return fromUrl;
    if (localStorage.getItem('win_active_nav') === 'Solicitudes Telegram') return 'bot_telegram';
    const saved = localStorage.getItem('win_view_mode') as ViewMode;
    return saved && VALID_VIEWS.includes(saved) ? saved : 'ejecutiva';
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('win_sidebar_collapsed') === 'true';
  });
  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('win_sidebar_collapsed', String(next));
      return next;
    });
  };
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('win_theme') === 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('win_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('win_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('win_active_nav', activeNav);
    localStorage.setItem('win_view_mode', viewMode);

    const url = new URL(window.location.href);
    url.searchParams.set('nav', activeNav);
    if (activeNav === 'Dashboard') {
      url.searchParams.set('view', viewMode);
    } else {
      url.searchParams.delete('view');
    }
    window.history.replaceState({}, '', url.toString());
  }, [activeNav, viewMode]);

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const navParam = params.get('nav') as NavSection;
      const viewParam = params.get('view') as ViewMode;
      if (navParam && VALID_NAVS.includes(navParam)) setActiveNav(navParam);
      if (viewParam && VALID_VIEWS.includes(viewParam)) setViewMode(viewParam);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [startDate, setStartDate] = useState<string>(() => {
    return sessionStorage.getItem('win_startDate') || new Date().toLocaleDateString('en-CA');
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return sessionStorage.getItem('win_endDate') || new Date().toLocaleDateString('en-CA');
  });
  const [selectedServices, setSelectedServices] = useState<string[]>(() => {
    const saved = sessionStorage.getItem('win_selectedServices');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });
  const [globalSearch, setGlobalSearch] = useState<string>(() => {
    return sessionStorage.getItem('win_globalSearch') || '';
  });
  const [ignoreDates, setIgnoreDates] = useState<boolean>(() => {
    return sessionStorage.getItem('win_ignoreDates') === 'true';
  });

  useEffect(() => {
    sessionStorage.setItem('win_startDate', startDate);
    sessionStorage.setItem('win_endDate', endDate);
    sessionStorage.setItem('win_selectedServices', JSON.stringify(selectedServices));
    sessionStorage.setItem('win_globalSearch', globalSearch);
    sessionStorage.setItem('win_ignoreDates', String(ignoreDates));
  }, [startDate, endDate, selectedServices, globalSearch, ignoreDates]);

  const [selectedOrder, setSelectedOrder] = useState<RealOrder | null>(null);
  const [consultTrigger, setConsultTrigger] = useState<number>(0);
  const [assistantOpen, setAssistantOpen] = useState<boolean>(() => {
    return localStorage.getItem('win_assistant_open') === 'true';
  });
  const toggleAssistant = () => {
    setAssistantOpen((prev) => {
      const next = !prev;
      localStorage.setItem('win_assistant_open', String(next));
      return next;
    });
  };

  const { data: filtersData } = useQuery<any>({
    queryKey: ['catalogFilters'],
    enabled: Boolean(authUser),
    queryFn: ({ signal }): Promise<any> => (apiFetch as any)('/api/filters', { signal }),
    staleTime: 1000 * 60 * 30,
  });

  // Filtrar servicios disponibles según el Rol del usuario logueado
  const rawServiceOptions: string[] =
    filtersData?.ok && Array.isArray(filtersData.servicios) && filtersData.servicios.length > 0
      ? filtersData.servicios
      : DEFAULT_SERVICES;

  const allowedRoleServices = authUser?.permisos?.servicios || ['*'];
  const isAllServicesAllowed = allowedRoleServices.includes('*');

  const serviceOptions: string[] = isAllServicesAllowed
    ? rawServiceOptions
    : rawServiceOptions.filter((s) => allowedRoleServices.includes(s));

  // Subvistas del Dashboard permitidas por el Rol
  const allowedViews = authUser?.permisos?.vistas || ['*'];
  const canSeeView = (v: NavSection) =>
    v === 'Inicio' ||
    v === 'Eficiencia' ||
    v === 'Experiencia (CSAT)' ||
    v === 'ATC Llamadas' ||
    v === 'Fotos Técnicos' ||
    allowedViews.includes('*') ||
    allowedViews.includes(v);

  const allowedSubviews = authUser?.permisos?.subvistas || ['*'];
  const canSeeSubview = (sv: ViewMode) =>
    sv === 'impacto' ||
    allowedSubviews.includes('*') ||
    allowedSubviews.includes(sv) ||
    (sv === 'tecnicos' && allowedSubviews.includes('operaciones')) ||
    (sv === 'bot_telegram' && allowedViews.includes('Solicitudes Telegram'));

  // Sincronizar permisos y renovar token JWT desde la BD al montar
  useEffect(() => {
    if (!authUser) return;
    apiFetch('/api/auth/me')
      .then((res) => {
        if (res?.ok && res.user) {
          if (res.token) localStorage.setItem(AUTH_TOKEN_KEY, res.token);
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
          setAuthUser(res.user);
        }
      })
      .catch(() => { });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id]);

  // Forzar limpieza de servicios, vistas y subvistas cuando cambia el rol del usuario
  useEffect(() => {
    if (!authUser) return;

    // 1. Limpiar servicios seleccionados en el Header que no pertenezcan al rol
    if (!isAllServicesAllowed) {
      setSelectedServices((prev) => {
        const valid = prev.filter((s) => allowedRoleServices.includes(s));
        return valid.length !== prev.length ? valid : prev;
      });
    }

    // 2. Si la vista actual (ej. 'Accesos') no está permitida para el rol, redirigir a la primera permitida
    if (!canSeeView(activeNav)) {
      const firstAllowed = VALID_NAVS.find((v) => canSeeView(v)) || 'Dashboard';
      setActiveNav(firstAllowed);
    }

    // 3. Si la subvista del Dashboard (ej. 'operaciones') no está permitida, redirigir a la primera permitida
    if (!canSeeSubview(viewMode)) {
      const firstSub = VALID_VIEWS.find((sv) => canSeeSubview(sv)) || 'ejecutiva';
      setViewMode(firstSub);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, activeNav, viewMode]);

  const validSelectedServices = isAllServicesAllowed
    ? selectedServices
    : selectedServices.filter((s) => allowedRoleServices.includes(s));

  const service =
    validSelectedServices.length > 0
      ? validSelectedServices.join(',')
      : isAllServicesAllowed
        ? 'Todos los servicios'
        : serviceOptions.join(',');

  // Base scope permitido para la consulta inicial según el rol (permite filtrado en memoria a 0 ms)
  const baseServiceScope = isAllServicesAllowed
    ? 'Todos los servicios'
    : serviceOptions.join(',');

  const zone = 'Todas las zonas';
  const sectorOptions: string[] = filtersData?.sectores || filtersData?.zonas || EMPTY_ARRAY;
  const partnerOptions: string[] = filtersData?.partners || EMPTY_ARRAY;

  // === SEGMENTO: EVITAR CONSULTA DE DASHBOARD WSP EN VISTAS AUTÓNOMAS ===
  const needsMainDashboard =
    activeNav === 'Inicio' ||
    (activeNav === 'Dashboard' &&
      viewMode !== 'operaciones' &&
      viewMode !== 'tecnicos' &&
      viewMode !== 'impacto' &&
      viewMode !== 'bot_telegram');

  const {
    data: dashData,
    isFetching: loading,
    isError,
    error: queryError,
    refetch: refetchDashboard,
  } = useQuery<any>({
    queryKey: ['dashboardMain', startDate, endDate, baseServiceScope, zone, consultTrigger, authUser?.documento],
    enabled: Boolean(authUser) && needsMainDashboard,
    queryFn: async ({ signal }): Promise<any> => {
      const params = new URLSearchParams({
        startDate,
        endDate,
        service: baseServiceScope,
        zone,
        refresh: consultTrigger > 0 ? 'true' : 'false',
      });
      return (apiFetch as any)(`/api/dashboard?${params.toString()}`, { signal });
    },
    placeholderData: (prev: any) => prev,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
    refetchOnWindowFocus: false,
  });

  const queryClient = useQueryClient();

  // === SEGMENTO: PREFETCHING BAJO INTENCIÓN (HOVER / FOCUS CON DEBOUNCE) ===
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelScheduledPrefetch = useCallback(() => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelScheduledPrefetch(), [cancelScheduledPrefetch]);

  const schedulePrefetchSubView = useCallback(
    (targetMode: ViewMode) => {
      if (!authUser) return;

      if (targetMode === 'ejecutiva') void import('./views/ExecutiveView');
      else if (targetMode === 'operativa') void import('./views/OperationalView');
      else if (targetMode === 'operaciones') void import('./views/OperationsDashboardView');
      else if (targetMode === 'tecnicos') void import('./features/operacion-tecnicos');
      else if (targetMode === 'impacto') void import('./views/CohortComparisonView');
      else if (targetMode === 'bot_telegram') {
        void import('./features/telegram-solicitudes/TelegramSolicitudesView');
      }

      if (activeNav === 'Dashboard' && viewMode === targetMode) return;

      cancelScheduledPrefetch();
      prefetchTimerRef.current = setTimeout(() => {
        if (targetMode === 'ejecutiva' || targetMode === 'operativa') {
          const params = new URLSearchParams({
            startDate,
            endDate,
            service: baseServiceScope,
            zone,
            refresh: 'false',
          });
          void queryClient.prefetchQuery({
            queryKey: [
              'dashboardMain',
              startDate,
              endDate,
              baseServiceScope,
              zone,
              consultTrigger,
              authUser.documento,
            ],
            queryFn: () => apiFetch(`/api/dashboard?${params.toString()}`),
            staleTime: 1000 * 60 * 5,
          });
          return;
        }

        const opsParams = new URLSearchParams({
          startDate,
          endDate,
          service: baseServiceScope,
          q: globalSearch,
          ignoreDates: ignoreDates ? 'true' : 'false',
          refresh: 'false',
        });

        if (targetMode === 'operaciones') {
          void queryClient.prefetchQuery({
            queryKey: [
              'operationsDashboard',
              startDate,
              endDate,
              baseServiceScope,
              globalSearch,
              ignoreDates,
              consultTrigger,
            ],
            queryFn: () => apiFetch(`/api/operations?${opsParams.toString()}`),
            staleTime: 1000 * 60 * 5,
          });
        } else if (targetMode === 'impacto') {
          void queryClient.prefetchQuery({
            queryKey: [
              'cohortsDashboard',
              startDate,
              endDate,
              baseServiceScope,
              globalSearch,
              ignoreDates,
              consultTrigger,
            ],
            queryFn: () => apiFetch(`/api/cohorts?${opsParams.toString()}`),
            staleTime: 1000 * 60 * 5,
          });
        }
      }, 140);
    },
    [
      authUser,
      activeNav,
      viewMode,
      cancelScheduledPrefetch,
      startDate,
      endDate,
      baseServiceScope,
      zone,
      globalSearch,
      ignoreDates,
      consultTrigger,
      queryClient,
    ]
  );

  const schedulePrefetchNav = useCallback(
    (targetNav: NavSection) => {
      if (!authUser) return;

      if (targetNav === 'Inicio') void import('./views/HomeView');
      else if (targetNav === 'Dashboard') {
        schedulePrefetchSubView(viewMode);
        return;
      } else if (targetNav === 'Órdenes') void import('./views/OrdersView');
      else if (targetNav === 'Seguimiento') void import('./views/TrackingView');
      else if (targetNav === 'Eficiencia') void import('./views/EfficiencyView');
      else if (targetNav === 'Experiencia (CSAT)') void import('./views/CsatView');
      else if (targetNav === 'ATC Llamadas') void import('./views/AtcLlamadasView');
      else if (targetNav === 'Fotos Técnicos') void import('./features/fotos-tecnicos');
      else if (targetNav === 'Accesos') void import('./views/UsersRolesView');

      if (activeNav === targetNav) return;

      cancelScheduledPrefetch();
      prefetchTimerRef.current = setTimeout(() => {
        if (targetNav === 'Experiencia (CSAT)') {
          const csatParams = new URLSearchParams({
            startDate,
            endDate,
            service: baseServiceScope,
            q: globalSearch,
            ignoreDates: ignoreDates ? 'true' : 'false',
            refresh: 'false',
          });
          void queryClient.prefetchQuery({
            queryKey: [
              'csatApp',
              startDate,
              endDate,
              baseServiceScope,
              globalSearch,
              ignoreDates,
              consultTrigger,
            ],
            queryFn: () => apiFetch(`/api/csat?${csatParams.toString()}`),
            staleTime: 1000 * 60 * 5,
          });
        } else if (targetNav === 'Eficiencia') {
          const effParams = new URLSearchParams({
            startDate,
            endDate,
            service,
            q: globalSearch,
            ignoreDates: ignoreDates ? 'true' : 'false',
            soloSos: 'false',
            refresh: 'false',
          });
          void queryClient.prefetchQuery({
            queryKey: [
              'efficiencyAi',
              startDate,
              endDate,
              service,
              globalSearch,
              ignoreDates,
              false,
              consultTrigger,
            ],
            queryFn: () => apiFetch(`/api/efficiency?${effParams.toString()}`),
            staleTime: 1000 * 60 * 5,
          });
        } else if (targetNav === 'Órdenes') {
          const defaultColFilters = {
            orden: '',
            cliente: '',
            operacion: [],
            sector: [],
            partner: [],
            estadoOt: [],
            wsp: [],
            tracking: [],
          };
          const ordParams = new URLSearchParams({
            startDate,
            endDate,
            service,
            q: globalSearch,
            ignoreDates: ignoreDates ? 'true' : 'false',
            orden: '',
            cliente: '',
            operacion: 'Todos',
            sector: 'Todos',
            partner: 'Todos',
            estadoOt: 'Todos',
            wsp: 'Todos',
            tracking: 'Todos',
            page: '1',
            pageSize: '50',
          });
          void queryClient.prefetchQuery({
            queryKey: [
              'ordersSearch',
              startDate,
              endDate,
              service,
              globalSearch,
              ignoreDates,
              defaultColFilters,
              1,
            ],
            queryFn: () => apiFetch(`/api/orders/search?${ordParams.toString()}`),
            staleTime: 1000 * 60 * 3,
          });
        } else if (targetNav === 'Seguimiento') {
          const savedConChat = sessionStorage.getItem('trk_soloConChat');
          const soloConChatBool = savedConChat !== null ? savedConChat === 'true' : true;
          const soloSosBool = sessionStorage.getItem('trk_soloSos') === 'true';
          const soloLogChatBool = sessionStorage.getItem('trk_soloLogChat') === 'true';
          const slaVal = sessionStorage.getItem('trk_sla') || 'Todos';
          const turnoVal = sessionStorage.getItem('trk_turno') || 'Todos';
          const pageVal = Number(sessionStorage.getItem('trk_page')) || 1;

          const trkParams = new URLSearchParams({
            startDate,
            endDate,
            service,
            q: globalSearch,
            ignoreDates: ignoreDates ? 'true' : 'false',
            soloConChat: String(soloConChatBool),
            soloSos: String(soloSosBool),
            soloLogChat: String(soloLogChatBool),
            sla: slaVal,
            turno: turnoVal,
            page: String(pageVal),
            pageSize: '50',
            refresh: 'false',
          });
          void queryClient.prefetchQuery({
            queryKey: [
              'trackingSearch',
              startDate,
              endDate,
              service,
              globalSearch,
              ignoreDates,
              soloConChatBool,
              soloSosBool,
              soloLogChatBool,
              slaVal,
              turnoVal,
              pageVal,
              consultTrigger,
            ],
            queryFn: () => apiFetch(`/api/tracking/search?${trkParams.toString()}`),
            staleTime: 1000 * 60 * 3,
          });
        }
      }, 140);
    },
    [
      authUser,
      activeNav,
      viewMode,
      schedulePrefetchSubView,
      cancelScheduledPrefetch,
      startDate,
      endDate,
      service,
      baseServiceScope,
      globalSearch,
      ignoreDates,
      consultTrigger,
      queryClient,
    ]
  );

  const dbOnline = Boolean((dashData?.ok || filtersData?.ok) && !isError);
  const errorMsg = isError
    ? `No se pudo conectar a la API ${API_BASE_URL} (${(queryError as Error)?.message || 'Error'})`
    : dashData && !dashData.ok
      ? dashData.error || 'Error desconocido en la respuesta de la API'
      : null;

  // Nivel 1: Filtrado y Rollup reactivo en memoria para respuesta instantánea (0 ms)
  const filteredDashboard = useMemo(() => {
    if (!dashData?.ok) {
      return {
        kpis: null,
        evolution: EMPTY_ARRAY,
        dailyInRange: EMPTY_ARRAY,
        byEstadoOt: EMPTY_ARRAY,
        bySector: EMPTY_ARRAY,
        byTipoOperacion: EMPTY_ARRAY,
        orders: EMPTY_ARRAY,
        partners: EMPTY_ARRAY,
      };
    }

    const rawAggregated: any[] = dashData.rawAggregated || [];
    const allOrders: RealOrder[] = dashData.orders || [];
    const allPartners: PartnerRankItem[] = dashData.partners || [];

    // Fallback si no viniera rawAggregated
    if (rawAggregated.length === 0) {
      return {
        kpis: dashData.kpis || null,
        evolution: dashData.evolution || EMPTY_ARRAY,
        dailyInRange: dashData.dailyInRange || EMPTY_ARRAY,
        byEstadoOt: dashData.byEstadoOt || EMPTY_ARRAY,
        bySector: dashData.bySector || EMPTY_ARRAY,
        byTipoOperacion: dashData.byTipoOperacion || EMPTY_ARRAY,
        orders: allOrders,
        partners: allPartners,
      };
    }

    const isFiltering = validSelectedServices.length > 0;
    const filterSet = new Set(validSelectedServices.map((s) => s.trim().toUpperCase()));

    // Normalizar nombres de campos por si el backend envía *_calc
    const normalizedAgg = rawAggregated.map((r) => ({
      ...r,
      estado_ot: r.estado_ot || r.estado_ot_calc || 'Sin estado',
      sector_operativo: r.sector_operativo || r.sector_operativo_calc || 'SIN SECTOR',
      tipo_operacion: String(r.tipo_operacion || r.tipo_operacion_calc || 'OTROS').trim().toUpperCase(),
    }));

    // 1. Filtrar filas agregadas si hay selección específica de tipos de servicio
    const activeRows = isFiltering
      ? normalizedAgg.filter((r) => filterSet.has(r.tipo_operacion))
      : normalizedAgg;

    const dailyMap = new Map<string, any>();
    const estadoOtMap = new Map<string, any>();
    const sectorMap = new Map<string, any>();
    const tipoOpMap = new Map<string, any>();

    for (const r of activeRows) {
      const tot = Number(r.total || 0);
      const env = Number(r.enviados || 0);
      const lei = Number(r.leidos || 0);
      const trk = Number(r.tracking || 0);

      // Agrupación Diaria (evolutiva)
      const day = dailyMap.get(r.raw_date) || {
        raw_date: r.raw_date,
        fecha: r.fecha,
        fecha_full: r.fecha_full,
        total: 0,
        enviados: 0,
        leidos: 0,
        sent: 0,
        delivered: 0,
        failed: 0,
        no_enviado: 0,
        tracking: 0,
        origen_seguimiento: 0,
        origen_app: 0,
        origen_invitado: 0,
        alcance_seguimiento: 0,
        alcance_app: 0,
        alcance_invitado: 0,
        ordenes_multicanal: 0,
        sos_soporte: 0,
        autogestionados: 0,
        reprogramaciones: 0,
        encuestas: 0,
        leidos_sin_ingreso: 0,
        av_total: 0,
        av_enviados: 0,
        av_leidos: 0,
        av_tracking: 0,
        pref_total: 0,
        pref_enviados: 0,
        pref_leidos: 0,
        pref_tracking: 0,
      };
      day.total += tot;
      day.enviados += env;
      day.leidos += lei;
      day.sent += Number(r.sent || 0);
      day.delivered += Number(r.delivered || 0);
      day.failed += Number(r.failed || 0);
      day.no_enviado += Number(r.no_enviado || 0);
      day.tracking += trk;
      day.origen_seguimiento += Number(r.origen_seguimiento || 0);
      day.origen_app += Number(r.origen_app || 0);
      day.origen_invitado += Number(r.origen_invitado || 0);
      day.alcance_seguimiento += Number(r.alcance_seguimiento || 0);
      day.alcance_app += Number(r.alcance_app || 0);
      day.alcance_invitado += Number(r.alcance_invitado || 0);
      day.ordenes_multicanal += Number(r.ordenes_multicanal || 0);
      day.sos_soporte += Number(r.sos_soporte || 0);
      day.autogestionados += Number(r.autogestionados || 0);
      day.reprogramaciones += Number(r.reprogramaciones || 0);
      day.encuestas += Number(r.encuestas || 0);
      day.leidos_sin_ingreso += Number(r.leidos_sin_ingreso || 0);
      day.av_total += Number(r.av_total || 0);
      day.av_enviados += Number(r.av_enviados || 0);
      day.av_leidos += Number(r.av_leidos || 0);
      day.av_tracking += Number(r.av_tracking || 0);
      day.pref_total += Number(r.pref_total || 0);
      day.pref_enviados += Number(r.pref_enviados || 0);
      day.pref_leidos += Number(r.pref_leidos || 0);
      day.pref_tracking += Number(r.pref_tracking || 0);
      dailyMap.set(r.raw_date, day);

      // Desglose para el rango seleccionado (startDate..endDate)
      if (r.raw_date >= startDate && r.raw_date <= endDate) {
        // Estado OT
        const stKey = r.estado_ot || 'Sin estado';
        const st = estadoOtMap.get(stKey) || { estado_ot: stKey, total: 0, enviados: 0, leidos: 0, tracking: 0 };
        st.total += tot;
        st.enviados += env;
        st.leidos += lei;
        st.tracking += trk;
        estadoOtMap.set(stKey, st);

        // Sector Operativo
        const secKey = r.sector_operativo || 'SIN SECTOR';
        const sec = sectorMap.get(secKey) || { sector_operativo: secKey, total: 0, enviados: 0, no_enviados: 0, tracking: 0, leidos: 0 };
        sec.total += tot;
        sec.enviados += env;
        sec.no_enviados += Number(r.no_enviado || 0);
        sec.tracking += trk;
        sec.leidos += lei;
        sectorMap.set(secKey, sec);

        // Tipo de Operación
        const topKey = r.tipo_operacion || 'OTROS';
        const top = tipoOpMap.get(topKey) || { tipo: topKey, total: 0, enviados: 0 };
        top.total += tot;
        top.enviados += env;
        tipoOpMap.set(topKey, top);
      }
    }

    const dailyRows = Array.from(dailyMap.values()).sort((a, b) => a.raw_date.localeCompare(b.raw_date));
    const kpiRowsInRange = dailyRows.filter((r) => r.raw_date >= startDate && r.raw_date <= endDate);
    const byEstadoOt = Array.from(estadoOtMap.values()).sort((a, b) => b.total - a.total);
    const bySector = Array.from(sectorMap.values()).sort((a, b) => b.total - a.total);
    const byTipoOperacion = Array.from(tipoOpMap.values()).sort((a, b) => b.total - a.total);

    const computedKpis: KpiData = kpiRowsInRange.reduce(
      (acc, row) => ({
        total_ordenes: acc.total_ordenes + Number(row.total || 0),
        whs_enviados: acc.whs_enviados + Number(row.enviados || 0),
        whs_leidos: acc.whs_leidos + Number(row.leidos || 0),
        whs_sent: acc.whs_sent + Number(row.sent || 0),
        whs_delivered: acc.whs_delivered + Number(row.delivered || 0),
        whs_failed: acc.whs_failed + Number(row.failed || 0),
        whs_no_enviado: acc.whs_no_enviado + Number(row.no_enviado || 0),
        ingreso_tracking: acc.ingreso_tracking + Number(row.tracking || 0),
        origen_seguimiento: (acc.origen_seguimiento || 0) + Number(row.origen_seguimiento || 0),
        origen_app: (acc.origen_app || 0) + Number(row.origen_app || 0),
        origen_invitado: (acc.origen_invitado || 0) + Number(row.origen_invitado || 0),
        alcance_seguimiento: (acc.alcance_seguimiento || 0) + Number(row.alcance_seguimiento || 0),
        alcance_app: (acc.alcance_app || 0) + Number(row.alcance_app || 0),
        alcance_invitado: (acc.alcance_invitado || 0) + Number(row.alcance_invitado || 0),
        ordenes_multicanal: (acc.ordenes_multicanal || 0) + Number(row.ordenes_multicanal || 0),
        sos_soporte: acc.sos_soporte + Number(row.sos_soporte || 0),
        autogestionados: acc.autogestionados + Number(row.autogestionados || 0),
        reprogramaciones: acc.reprogramaciones + Number(row.reprogramaciones || 0),
        encuestas_respondidas: acc.encuestas_respondidas + Number(row.encuestas || 0),
        csat_avg: dashData.kpis?.csat_avg || '0.0',
        leidos_sin_ingreso: acc.leidos_sin_ingreso + Number(row.leidos_sin_ingreso || 0),
        av_total: acc.av_total + Number(row.av_total || 0),
        av_enviados: acc.av_enviados + Number(row.av_enviados || 0),
        av_leidos: acc.av_leidos + Number(row.av_leidos || 0),
        av_tracking: acc.av_tracking + Number(row.av_tracking || 0),
        pref_total: acc.pref_total + Number(row.pref_total || 0),
        pref_enviados: acc.pref_enviados + Number(row.pref_enviados || 0),
        pref_leidos: acc.pref_leidos + Number(row.pref_leidos || 0),
        pref_tracking: acc.pref_tracking + Number(row.pref_tracking || 0),
      }),
      {
        total_ordenes: 0,
        whs_enviados: 0,
        whs_leidos: 0,
        whs_sent: 0,
        whs_delivered: 0,
        whs_failed: 0,
        whs_no_enviado: 0,
        ingreso_tracking: 0,
        origen_seguimiento: 0,
        origen_app: 0,
        origen_invitado: 0,
        alcance_seguimiento: 0,
        alcance_app: 0,
        alcance_invitado: 0,
        ordenes_multicanal: 0,
        sos_soporte: 0,
        autogestionados: 0,
        reprogramaciones: 0,
        encuestas_respondidas: 0,
        csat_avg: dashData.kpis?.csat_avg || '0.0',
        leidos_sin_ingreso: 0,
        av_total: 0,
        av_enviados: 0,
        av_leidos: 0,
        av_tracking: 0,
        pref_total: 0,
        pref_enviados: 0,
        pref_leidos: 0,
        pref_tracking: 0,
      }
    );

    const hasOrigenBreakdown = activeRows.some(
      (r) =>
        r.origen_seguimiento !== undefined ||
        r.origen_app !== undefined ||
        r.origen_invitado !== undefined
    );
    if (!hasOrigenBreakdown && computedKpis.ingreso_tracking > 0) {
      computedKpis.origen_seguimiento = computedKpis.ingreso_tracking;
    }

    const hasAlcanceBreakdown = activeRows.some(
      (r) =>
        r.alcance_seguimiento !== undefined ||
        r.alcance_app !== undefined ||
        r.alcance_invitado !== undefined
    );
    if (!hasAlcanceBreakdown) {
      computedKpis.alcance_seguimiento = computedKpis.origen_seguimiento || 0;
      computedKpis.alcance_app = computedKpis.origen_app || 0;
      computedKpis.alcance_invitado = computedKpis.origen_invitado || 0;
    }

    const encuestasByService: any[] = dashData.encuestasByService || [];
    let filteredPartners: PartnerRankItem[] = allPartners;

    if (!isFiltering && dashData.kpis) {
      if (dashData.kpis.reprogramaciones !== undefined) {
        computedKpis.reprogramaciones = dashData.kpis.reprogramaciones;
      }
      computedKpis.encuestas_respondidas = Number(dashData.kpis.encuestas_respondidas || 0);
      computedKpis.csat_avg = Number(dashData.kpis.csat_avg || 0);
    } else if (isFiltering) {
      const activeEnc = encuestasByService.filter((e) =>
        filterSet.has(String(e.tipo_operacion || '').trim().toUpperCase())
      );

      const pMap = new Map<string, { partner: string; surveys: number; sumPoints: number }>();
      let totalSv = 0;
      let totalPts = 0;

      for (const e of activeEnc) {
        const sv = Number(e.surveys || 0);
        const avg = Number(e.avg_score || 0);
        totalSv += sv;
        totalPts += avg * sv;
        const cur = pMap.get(e.partner) || { partner: e.partner, surveys: 0, sumPoints: 0 };
        cur.surveys += sv;
        cur.sumPoints += avg * sv;
        pMap.set(e.partner, cur);
      }

      computedKpis.encuestas_respondidas = totalSv;
      computedKpis.csat_avg = totalSv > 0 ? Number((totalPts / totalSv).toFixed(2)) : 0;

      filteredPartners = Array.from(pMap.values())
        .map((p) => ({
          partner: p.partner,
          surveys: p.surveys,
          avg_score: p.surveys > 0 ? p.sumPoints / p.surveys : 0,
        }))
        .sort((a, b) => b.avg_score - a.avg_score || b.surveys - a.surveys)
        .slice(0, 6)
        .map((r, idx) => {
          const csatPct = (r.avg_score / 5) * 100;
          return {
            rank: idx + 1,
            name: r.partner,
            surveys: r.surveys,
            score: r.avg_score.toFixed(1).replace('.', ','),
            csat: `${csatPct.toFixed(1).replace('.', ',')}%`,
          };
        });
    }

    const filteredOrders = isFiltering
      ? allOrders.filter((o: any) =>
          filterSet.has(String(o.servicio_tipo || o.tipo_operacion || '').toUpperCase())
        )
      : allOrders;

    return {
      kpis: computedKpis,
      evolution: dailyRows,
      dailyInRange: kpiRowsInRange,
      byEstadoOt,
      bySector,
      byTipoOperacion,
      orders: filteredOrders,
      partners: filteredPartners,
    };
  }, [dashData, validSelectedServices, startDate, endDate]);

  const {
    kpis,
    evolution,
    dailyInRange,
    byEstadoOt,
    bySector,
    byTipoOperacion,
    orders,
    partners,
  } = filteredDashboard;

  const calc: CalculatedMetrics = useMemo(() => {
    const total = Number(kpis?.total_ordenes || 0);
    const enviados = Number(kpis?.whs_enviados || 0);
    const leidos = Number(kpis?.whs_leidos || 0);
    const sent = Number(kpis?.whs_sent || 0);
    const delivered = Number(kpis?.whs_delivered || 0);
    const failed = Number(kpis?.whs_failed || 0);
    const noEnviado = Number(kpis?.whs_no_enviado || 0);
    const tracking = Number(kpis?.ingreso_tracking || 0);
    const origenSeg = Number(kpis?.origen_seguimiento || 0);
    const origenApp = Number(kpis?.origen_app || 0);
    const origenInv = Number(kpis?.origen_invitado || 0);
    const totalOrigen = origenSeg + origenApp + origenInv;
    const alcanceSeg = Math.max(origenSeg, Number(kpis?.alcance_seguimiento ?? origenSeg));
    const alcanceApp = Math.max(origenApp, Number(kpis?.alcance_app ?? origenApp));
    const alcanceInv = Math.max(origenInv, Number(kpis?.alcance_invitado ?? origenInv));
    const multicanal = Number(kpis?.ordenes_multicanal || 0);
    const sos = Number(kpis?.sos_soporte || 0);
    const autogestion =
      kpis?.autogestionados !== undefined
        ? Number(kpis.autogestionados)
        : Math.max(0, tracking - sos);
    const reprog = Number(kpis?.reprogramaciones || 0);
    const encuestas = Number(kpis?.encuestas_respondidas || 0);
    const leidosSinIngreso = Number(kpis?.leidos_sin_ingreso || 0);

    const avTotal = Number(kpis?.av_total || 0);
    const avEnviados = Number(kpis?.av_enviados || 0);
    const avLeidos = Number(kpis?.av_leidos || 0);
    const avTracking = Number(kpis?.av_tracking || 0);

    const prefTotal = Number(kpis?.pref_total || 0);
    const prefEnviados = Number(kpis?.pref_enviados || 0);
    const prefLeidos = Number(kpis?.pref_leidos || 0);
    const prefTracking = Number(kpis?.pref_tracking || 0);

    const fmt = (n: number) => n.toLocaleString('es-PE');
    const pct = (num: number, den: number) =>
      den > 0 ? ((num / den) * 100).toFixed(1).replace('.', ',') : '0,0';

    const avPctNum = avEnviados > 0 ? (avTracking / avEnviados) * 100 : 0;
    const prefPctNum = prefEnviados > 0 ? (prefTracking / prefEnviados) * 100 : 0;

    return {
      ordenes: fmt(total),
      whsEnviados: fmt(enviados),
      whsPct: pct(enviados, total),
      leidos: fmt(leidos),
      readPct: pct(leidos, enviados),
      tracking: fmt(tracking),
      trackPct: pct(tracking, enviados),
      trackOverReadPct: pct(tracking, leidos),
      origenSeguimiento: fmt(origenSeg),
      origenSeguimientoPct: pct(origenSeg, totalOrigen),
      origenSeguimientoRaw: origenSeg,
      origenApp: fmt(origenApp),
      origenAppPct: pct(origenApp, totalOrigen),
      origenAppRaw: origenApp,
      origenInvitado: fmt(origenInv),
      origenInvitadoPct: pct(origenInv, totalOrigen),
      origenInvitadoRaw: origenInv,
      alcanceSeguimiento: fmt(alcanceSeg),
      alcanceSeguimientoPct: pct(alcanceSeg, tracking),
      alcanceSeguimientoRaw: alcanceSeg,
      alcanceApp: fmt(alcanceApp),
      alcanceAppPct: pct(alcanceApp, tracking),
      alcanceAppRaw: alcanceApp,
      alcanceInvitado: fmt(alcanceInv),
      alcanceInvitadoPct: pct(alcanceInv, tracking),
      alcanceInvitadoRaw: alcanceInv,
      ordenesMulticanal: fmt(multicanal),
      ordenesMulticanalRaw: multicanal,
      sosCount: fmt(sos),
      sosOverEnvPct: pct(sos, enviados),
      sosOverTrackPct: pct(sos, tracking),
      autogestionCount: fmt(autogestion),
      autogestionPct: pct(autogestion, tracking),
      reprog: fmt(reprog),
      csatCount: fmt(encuestas),
      sent: fmt(sent),
      sentPct: pct(sent, enviados),
      delivered: fmt(delivered),
      deliveredPct: pct(delivered, enviados),
      failed: fmt(failed),
      failedPct: pct(failed, total),
      noEnviado: fmt(noEnviado),
      noEnviadoPct: pct(noEnviado, total),
      leidosSinIngreso: fmt(leidosSinIngreso),
      leidosSinIngresoPct: pct(leidosSinIngreso, enviados),
      avTotalFmt: fmt(avTotal),
      avEnviadosFmt: fmt(avEnviados),
      avTrackingFmt: fmt(avTracking),
      avPct: pct(avTracking, avEnviados),
      avOverReadPct: pct(avTracking, avLeidos),
      avBarWidth: avTracking > 0 ? Math.min(100, Math.max(8, Math.round(avPctNum * 2.2))) : 0,
      prefTotalFmt: fmt(prefTotal),
      prefEnviadosFmt: fmt(prefEnviados),
      prefTrackingFmt: fmt(prefTracking),
      prefPct: pct(prefTracking, prefEnviados),
      prefOverReadPct: pct(prefTracking, prefLeidos),
      prefBarWidth: prefTracking > 0 ? Math.min(100, Math.max(8, Math.round(prefPctNum * 2.2))) : 0,
    };
  }, [kpis]);

  // Si no hay sesión activa, renderizar pantalla de Login
  if (!authUser) {
    return <LoginView onLoginSuccess={(user) => setAuthUser(user)} />;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F8F9FA] text-slate-800 font-sans relative">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs z-40 md:hidden transition-opacity"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <Sidebar
        activeNav={activeNav}
        viewMode={viewMode}
        setActiveNav={setActiveNav}
        setViewMode={setViewMode}
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        allowedViews={authUser.permisos?.vistas || ['*']}
        allowedSubviews={authUser.permisos?.subvistas || ['*']}
        authUser={authUser}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
        onPrefetchNav={schedulePrefetchNav}
        onPrefetchSubView={schedulePrefetchSubView}
        onCancelPrefetch={cancelScheduledPrefetch}
      />

      <main
        className={`flex-1 max-w-full min-w-0 ${
          activeNav === 'Seguimiento'
            ? 'p-3 sm:p-4 lg:p-5 h-screen overflow-hidden flex flex-col gap-3'
            : 'p-4 sm:p-6 lg:p-8 overflow-y-auto space-y-5'
        }`}
      >

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs flex items-center justify-between shadow-xs">
            <span><strong>Aviso de conexión:</strong> {errorMsg}</span>
            <button
              onClick={() => {
                setConsultTrigger((prev) => prev + 1);
                refetchDashboard();
              }}
              className="px-3 py-1 bg-rose-100 hover:bg-rose-200 text-rose-900 rounded-lg font-bold transition"
            >
              Reintentar
            </button>
          </div>
        )}

        <Header
          activeNav={activeNav}
          viewMode={viewMode}
          loading={loading}
          dbOnline={dbOnline}
          startDate={startDate}
          endDate={endDate}
          selectedServices={selectedServices}
          serviceOptions={serviceOptions}
          globalSearch={globalSearch}
          ignoreDates={ignoreDates}
          setStartDate={setStartDate}
          setEndDate={setEndDate}
          setSelectedServices={setSelectedServices}
          setGlobalSearch={setGlobalSearch}
          setIgnoreDates={setIgnoreDates}
          onConsult={() => setConsultTrigger((prev) => prev + 1)}
          onToggleSidebar={() => setMobileMenuOpen(!mobileMenuOpen)}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        />

        <Suspense fallback={<div className="h-64 rounded-2xl bg-white/60 animate-pulse border border-slate-100" />}>
          {activeNav === 'Inicio' && (
            <HomeView
              authUser={authUser}
              calc={calc}
              kpis={kpis}
              startDate={startDate}
              endDate={endDate}
              service={service}
              serviceOptions={serviceOptions}
              canSeeView={canSeeView}
              canSeeSubview={canSeeSubview}
              onNavigate={(nav, subview) => {
                setActiveNav(nav);
                if (subview) setViewMode(subview);
              }}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'Dashboard' && (
            <>
              {/* === SEGMENTO: SUBPESTAÑAS DE DASHBOARD === */}
              <div className="flex items-center justify-between">
                <div
                  onMouseLeave={cancelScheduledPrefetch}
                  onMouseOver={(e) => {
                    const txt = (e.target as HTMLElement | null)?.closest('button')?.textContent?.trim();
                    if (txt === 'Vista Ejecutiva') schedulePrefetchSubView('ejecutiva');
                    else if (txt === 'Vista Operativa') schedulePrefetchSubView('operativa');
                    else if (txt === 'Operaciones Campo') schedulePrefetchSubView('operaciones');
                    else if (txt === 'Operación Técnicos') schedulePrefetchSubView('tecnicos');
                    else if (txt?.startsWith('Impacto')) schedulePrefetchSubView('impacto');
                    else if (txt === 'Bot Telegram') schedulePrefetchSubView('bot_telegram');
                  }}
                  className="flex flex-wrap items-center gap-2 bg-slate-200/60 p-1 rounded-2xl border border-slate-200/60"
                >
                  {canSeeSubview('ejecutiva') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('ejecutiva')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'ejecutiva'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Activity
                        size={14}
                        className={viewMode === 'ejecutiva' ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                      <span>Vista Ejecutiva</span>
                    </button>
                  )}

                  {canSeeSubview('operativa') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('operativa')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'operativa'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ClipboardList
                        size={14}
                        className={viewMode === 'operativa' ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                      <span>Vista Operativa</span>
                    </button>
                  )}

                  {canSeeSubview('operaciones') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('operaciones')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'operaciones'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Wrench
                        size={14}
                        className={viewMode === 'operaciones' ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                      <span>Operaciones Campo</span>
                    </button>
                  )}

                  {canSeeSubview('tecnicos') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('tecnicos')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'tecnicos'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Wrench
                        size={14}
                        className={viewMode === 'tecnicos' ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                      <span>Operación Técnicos</span>
                    </button>
                  )}

                  {canSeeSubview('impacto') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('impacto')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'impacto'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <GitCompare
                        size={14}
                        className={viewMode === 'impacto' ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                      <span>Impacto WIN en Ruta (A/B)</span>
                    </button>
                  )}

                  {canSeeSubview('bot_telegram') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('bot_telegram')}
                      className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-xl transition ${
                        viewMode === 'bot_telegram'
                          ? 'bg-white text-[#FF5500] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Bot
                        size={14}
                        className={
                          viewMode === 'bot_telegram' ? 'text-[#FF5500]' : 'text-slate-400'
                        }
                      />
                      <span>Bot Telegram</span>
                    </button>
                  )}
                </div>
              </div>

              {/* === SEGMENTO: RUTEO EXCLUSIVO POR SUBVISTA SIN MEZCLA === */}
              {viewMode === 'bot_telegram' && (
                <TelegramSolicitudesView
                  startDate={startDate}
                  endDate={endDate}
                  service={service}
                  globalSearch={globalSearch}
                  ignoreDates={ignoreDates}
                  consultTrigger={consultTrigger}
                  onEnableHistory={() => setIgnoreDates(true)}
                  onSelectOrder={setSelectedOrder}
                />
              )}

              {viewMode === 'tecnicos' && (
                <OperacionTecnicosView
                  startDate={startDate}
                  endDate={endDate}
                  service={service}
                  globalSearch={globalSearch}
                  ignoreDates={ignoreDates}
                  consultTrigger={consultTrigger}
                  onSelectOrder={setSelectedOrder}
                />
              )}

              {viewMode === 'operaciones' && (
                <OperationsDashboardView
                  startDate={startDate}
                  endDate={endDate}
                  service={service}
                  serviceScope={baseServiceScope}
                  globalSearch={globalSearch}
                  ignoreDates={ignoreDates}
                  consultTrigger={consultTrigger}
                />
              )}

              {viewMode === 'impacto' && (
                <CohortComparisonView
                  startDate={startDate}
                  endDate={endDate}
                  service={service}
                  serviceScope={baseServiceScope}
                  globalSearch={globalSearch}
                  ignoreDates={ignoreDates}
                  consultTrigger={consultTrigger}
                  onSetDateRange={(s, e) => {
                    setStartDate(s);
                    setEndDate(e);
                  }}
                />
              )}

              {(viewMode === 'ejecutiva' || viewMode === 'operativa') && (
                <>
                  <KpiCards calc={calc} kpis={kpis} />
                  {viewMode === 'ejecutiva' ? (
                    <ExecutiveView calc={calc} evolution={evolution} partners={partners} />
                  ) : (
                    <OperationalView
                      calc={calc}
                      kpis={kpis}
                      dailyInRange={dailyInRange}
                      byEstadoOt={byEstadoOt}
                      bySector={bySector}
                      byTipoOperacion={byTipoOperacion}
                    />
                  )}
                </>
              )}
            </>
          )}

          {activeNav === 'Órdenes' && (
            <OrdersView
              orders={orders}
              startDate={startDate}
              endDate={endDate}
              service={service}
              globalSearch={globalSearch}
              ignoreDates={ignoreDates}
              serviceOptions={serviceOptions}
              sectorOptions={sectorOptions}
              partnerOptions={partnerOptions}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'Seguimiento' && (
            <TrackingView
              orders={orders}
              startDate={startDate}
              endDate={endDate}
              service={service}
              globalSearch={globalSearch}
              ignoreDates={ignoreDates}
              consultTrigger={consultTrigger}
              authUser={authUser}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'Eficiencia' && (
            <EfficiencyView
              startDate={startDate}
              endDate={endDate}
              service={service}
              globalSearch={globalSearch}
              ignoreDates={ignoreDates}
              consultTrigger={consultTrigger}
              onSetDateRange={(s, e) => {
                setStartDate(s);
                setEndDate(e);
              }}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'Experiencia (CSAT)' && (
            <CsatView
              startDate={startDate}
              endDate={endDate}
              service={service}
              serviceScope={baseServiceScope}
              globalSearch={globalSearch}
              ignoreDates={ignoreDates}
              consultTrigger={consultTrigger}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'ATC Llamadas' && (
            <AtcLlamadasView
              startDate={startDate}
              endDate={endDate}
              service={service}
              globalSearch={globalSearch}
              ignoreDates={ignoreDates}
              consultTrigger={consultTrigger}
              isAdmin={authUser.permisos?.rolCodigo === 'ADMIN' || allowedViews.includes('*')}
              onEnableHistory={() => setIgnoreDates(true)}
              onSelectOrder={setSelectedOrder}
            />
          )}

          {activeNav === 'Fotos Técnicos' && canSeeView('Fotos Técnicos') && (
            <FotosTecnicosView
              globalSearch={globalSearch}
              consultTrigger={consultTrigger}
            />
          )}

          {activeNav === 'Accesos' && canSeeView('Accesos') && <UsersRolesView />}
        </Suspense>

        <OrderDetailDrawer
          selectedOrder={selectedOrder}
          onClose={() => setSelectedOrder(null)}
        />
      </main>

      <ChatAssistantDrawer
        isOpen={assistantOpen}
        onToggle={toggleAssistant}
        startDate={startDate}
        endDate={endDate}
        ignoreDates={ignoreDates}
        service={service}
        onSelectOrder={setSelectedOrder}
      />
    </div>
  );
}