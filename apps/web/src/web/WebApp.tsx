import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import type { GatewayAccountState } from '@opencreator/protocol';
import { AppProviders } from '../app/AppProviders.js';
import { AppCapabilitiesContext } from '../app/app-capabilities.js';
import { formatRoute, parseRoute, type AppRoute } from '../app/routes.js';
import { AppLayout } from '../components/layout/AppLayout.js';
import PersonalCenterPage from '../features/account/PersonalCenterPage.js';
import { BillingRechargeProvider } from '../features/account/billing-recharge.js';
import type { ExternalNavigation } from '../host/bridge.js';
import DashboardGenerationHistory from '../features/dashboard/DashboardGenerationHistory.js';
// Standalone generation forms and the subtitle studio still share these base rules.
import '../features/dashboard/dashboard.css';
import WebDashboardHome from './WebDashboardHome.js';
import { WebBrandLinks } from './WebBrandHomeLink.js';
import { WebLanguageToggle } from './WebLanguageToggle.js';
import { readWebTheme, selectWebTheme } from './web-theme.js';
import { creatorWorkspaceForTemplate, type CreatorWorkspace } from '../features/dashboard/creator-workspace.js';
import { dashboardGenerationWorkspace, type DashboardGenerationMode } from '../features/dashboard/DashboardGenerationComposer.js';
import { OpenCreatorSidebar } from '../features/shell/OpenCreatorSidebar.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';
import type { WebAdapters } from './adapters/web-adapters.js';
import { billingReturnUrl } from './adapters/web-billing.js';
import { webCapabilities } from './capabilities.js';
import WebGenerationWorkspace from './workspaces/WebGenerationWorkspace.js';
import { AuthPaywallModals } from './workspaces/AuthPaywallModals.js';

function prepareBillingNavigation(): ExternalNavigation {
  const popup = window.open('about:blank', '_blank');
  if (!popup) throw new Error('popup_blocked');
  popup.opener = null;
  return {
    navigate(url) {
      const dest = new URL(url);
      if (!['/pricing', '/account'].includes(dest.pathname)) throw new Error('invalid_navigation');
      popup.location.replace(`${window.location.origin}${dest.pathname}${dest.search}${dest.hash}`);
    },
    close: () => popup.close()
  };
}

export function WebApp({ adapters }: { adapters: WebAdapters }) {
  return <AppCapabilitiesContext.Provider value={webCapabilities}>
    <AppProviders><WebShell adapters={adapters} /></AppProviders>
  </AppCapabilitiesContext.Provider>;
}

function WebShell({ adapters }: { adapters: WebAdapters }) {
  const l = useLocalizedCopy();
  const location = useLocation();
  const navigate = useNavigate();
  const route = parseRoute(location.pathname === '/history' ? '#/projects' : `#${location.pathname}${location.search}`);
  const workspace = route.view === 'workbench' && route.tool && webCapabilities.allowedWorkspaces?.includes(route.tool)
    ? route.tool : undefined;
  const jobId = route.view === 'workbench' && workspace ? route.jobId : undefined;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState(readWebTheme);
  const dark = theme === 'dark';
  const themeLabel = dark ? l('切换到暖陶石', 'Switch to Stone') : l('切换到暖曜黑', 'Switch to Obsidian');
  const preferences = <div className="web-preferences">
    <WebLanguageToggle />
    <button type="button" aria-label={themeLabel} title={themeLabel} onClick={() => {
      const next = dark ? 'light' : 'dark';
      selectWebTheme(next);
      setTheme(next);
    }}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
      <span>{dark ? l('暖陶石', 'Stone') : l('暖曜黑', 'Obsidian')}</span>
    </button>
  </div>;
  const [mode, setMode] = useState<DashboardGenerationMode>();
  const [accountState, setAccountState] = useState<GatewayAccountState>();
  const { account, history, telemetry, creator } = adapters;
  const dialog = useSyncExternalStore(creator.access.subscribe, creator.access.getSnapshot);
  const [billingRevision, setBillingRevision] = useState(0);
  const lastWorkspace = useRef<CreatorWorkspace>();
  // Keep the originating composer mounted when the new job gets a URL.
  // Remounting here would discard the local File and abort the running queue.
  const inlineJob = useRef<{ id: string; workspace?: CreatorWorkspace }>();
  const composerWorkspace = jobId && inlineJob.current?.id === jobId ? inlineJob.current.workspace : workspace;
  useEffect(() => {
    if (inlineJob.current?.id !== jobId) inlineJob.current = undefined;
  }, [jobId]);

  const dashboardVisible = route.view === 'dashboard' || (route.view === 'workbench' && !route.tool);
  const visibleWorkspace = (dashboardVisible || (workspace === 'video-translation' && !jobId)) && mode
    ? dashboardGenerationWorkspace(mode) : workspace;
  const identityOnly = (dashboardVisible || route.view === 'workbench') &&
    (!visibleWorkspace || visibleWorkspace === 'video-translation');
  useEffect(() => {
    if (!dashboardVisible && !workspace) setMode(undefined);
  }, [dashboardVisible, workspace]);
  useEffect(() => {
    if (lastWorkspace.current === visibleWorkspace) return;
    lastWorkspace.current = visibleWorkspace;
    if (visibleWorkspace) telemetry.trackEvent('route', 'web_workspace_open',
      visibleWorkspace === 'video-translation' ? 'translation' : visibleWorkspace === 'image-generation' ? 'image' : 'video');
  }, [visibleWorkspace, telemetry]);

  useEffect(() => {
    let active = true;
    const unsubscribe = account.subscribe((state, reason) => {
      setAccountState(state);
      if (reason === 'billing') setBillingRevision(value => value + 1);
    });
    void (identityOnly ? account.getShellState() : account.getState()).then(state => {
      if (active) setAccountState(state);
    }).catch(() => {
      if (active) setAccountState(undefined);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [account, identityOnly]);

  function go(destination: AppRoute, replace = false, shortcut?: DashboardGenerationMode) {
    setMobileOpen(false);
    navigate(formatRoute(destination).slice(1), { replace, state: { shortcut } });
  }
  const dashboard = () => go({ view: 'dashboard' });
  const openHistory = () => go({ view: 'projects' });
  function openWorkspace(tool: CreatorWorkspace | null, id?: string, options?: { replace?: boolean }) {
    if (tool && webCapabilities.allowedWorkspaces?.includes(tool)) {
      go({ view: 'workbench', tool, jobId: id }, options?.replace);
    } else {
      dashboard();
    }
  }

  // The shared parser maps legacy settings tabs to account and subscription.
  if (location.pathname.startsWith('/settings')) return <Navigate to="/dashboard" replace />;

  let main: ReactNode;
  const shortcut: DashboardGenerationMode | undefined = workspace && !jobId ? location.state?.shortcut : undefined;
  switch (route.view) {
    case 'subscription':
    case 'account':
      main = <PersonalCenterPage
        key={billingRevision}
        service={account}
        view={route.view}
        billingReturnUrl={billingReturnUrl()}
        prepareExternalNavigation={prepareBillingNavigation}
        billingOrderId={route.view === 'account' ? route.billingOrderId : undefined}
        accountState={accountState}
        onStateChange={setAccountState}
        onBack={dashboard}
      />;
      break;
    case 'projects':
      main = <DashboardGenerationHistory
        typeLabels={{ all: l('全部', 'All'), image: l('图像', 'Image'), video: l('视频', 'Video'),
          text: l('文案', 'Text'), audio: l('音频', 'Audio') }}
        service={creator}
        projectId={history.projectId}
        hideDeleteFilesOption={true}
        onBackCreation={dashboard}
        onOpenJob={job => openWorkspace(creatorWorkspaceForTemplate(job.templateId) ?? null, job.id)}
      />;
      break;
    default:
      if (workspace === 'image-generation' || workspace === 'video-generation') {
        main = <WebGenerationWorkspace key={`${workspace}:${jobId}`} adapters={adapters}
          requireReference={shortcut === 'image-edit' || shortcut === 'image-to-video'}
          tool={workspace} state={accountState} onStateChange={setAccountState} jobId={jobId} onBack={dashboard}
          onGenerated={id => openWorkspace(workspace, id, { replace: true })} />;
        break;
      }
      main = <WebDashboardHome
        key={composerWorkspace ?? 'home'}
        preferences={preferences}
        adapters={adapters} account={accountState} jobId={jobId} shortcut={shortcut}
        onStateChange={setAccountState} onHistory={openHistory} onModeChange={setMode} onBack={dashboard}
        onGenerated={openWorkspace}
        onJobCreated={id => {
          inlineJob.current = { id, workspace: composerWorkspace };
          openWorkspace('video-translation', id, { replace: true });
        }}
      />;
  }

  return <AppLayout
    main={<BillingRechargeProvider gatewayAccountService={account} gatewayState={accountState}
      billingReturnUrl={billingReturnUrl()} prepareExternalNavigation={prepareBillingNavigation}>
      {main}
      {dialog && <AuthPaywallModals dialog={dialog} />}
    </BillingRechargeProvider>}
    sidebarCollapsed={collapsed}
    mobileSidebarOpen={mobileOpen}
    onOpenMobileSidebar={() => setMobileOpen(true)}
    onCloseMobileSidebar={() => setMobileOpen(false)}
    sidebar={<><OpenCreatorSidebar
      projects={[]} conversations={[]} tasks={[]}
      collapsed={collapsed}
      activeWorkspace={workspace}
      activeGenerationMode={shortcut ?? mode}
      activeView={route.view === 'projects' || route.view === 'account' || route.view === 'subscription'
        ? route.view : 'dashboard'}
      gatewayAccountState={accountState}
      loadAccountAvatar={account?.getAvatar}
      onToggleCollapsed={() => setCollapsed(value => !value)}
      onOpenView={view => {
        if (view === 'projects') openHistory();
        else if (view === 'account') go({ view: 'account' });
        else dashboard();
      }}
      onOpenWorkspace={(tool, nextMode) => {
        const next = nextMode ?? (tool === 'video-translation' ? 'translation'
          : tool === 'video-generation' ? 'video' : 'image');
        setMode(next);
        if (webCapabilities.allowedWorkspaces?.includes(tool)) go({ view: 'workbench', tool }, false, next);
        else dashboard();
      }}
    />
    {preferences}
    <WebBrandLinks collapsed={collapsed} /></>}
  />;
}
