import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { GatewayAccountState } from '@opencreator/protocol';
import { AppProviders } from '../app/AppProviders.js';
import { AppCapabilitiesContext } from '../app/app-capabilities.js';
import { formatRoute, parseRoute, type AppRoute } from '../app/routes.js';
import { AppLayout } from '../components/layout/AppLayout.js';
import PersonalCenterPage from '../features/account/PersonalCenterPage.js';
import { BillingRechargeProvider } from '../features/account/billing-recharge.js';
import type { ExternalNavigation } from '../host/bridge.js';
import DashboardGenerationHistory from '../features/dashboard/DashboardGenerationHistory.js';
import DashboardPage from '../features/dashboard/DashboardPage.js';
import { creatorWorkspaceForTemplate, type CreatorWorkspace } from '../features/dashboard/creator-workspace.js';
import { selectDashboardGenerationMode, type DashboardGenerationMode } from '../features/dashboard/DashboardGenerationComposer.js';
import { OpenCreatorSettingsView } from '../features/settings/OpenCreatorSettingsView.js';
import { OpenCreatorSidebar } from '../features/shell/OpenCreatorSidebar.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';
import {
  applyAccentColor, readAccentColorPreference, readCustomAccentColorPreference,
  writeAccentColorPreference, writeCustomAccentColorPreference
} from '../styles/accent-color.js';
import { applyColorMode, readColorModePreference, writeColorModePreference } from '../styles/color-mode.js';
import type { WebAdapters } from './adapters/web-adapters.js';
import { billingReturnUrl } from './adapters/web-billing.js';
import { webCapabilities } from './capabilities.js';
import WebVideoTranslationWorkspace from './workspaces/WebVideoTranslationWorkspace.js';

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
  const route = parseRoute(`#${location.pathname}${location.search}`);
  const workspace = route.view === 'workbench' && route.tool && webCapabilities.allowedWorkspaces?.includes(route.tool)
    ? route.tool : undefined;
  const jobId = route.view === 'workbench' && workspace ? route.jobId : undefined;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mode, setMode] = useState<DashboardGenerationMode>();
  const [colorMode, setColorMode] = useState(readColorModePreference);
  const [accent, setAccent] = useState(readAccentColorPreference);
  const [customAccent, setCustomAccent] = useState(readCustomAccentColorPreference);
  const [accountState, setAccountState] = useState<GatewayAccountState>();
  const { account, history, telemetry } = adapters;
  const [billingRevision, setBillingRevision] = useState(0);
  const lastWorkspace = useRef<CreatorWorkspace>();
  // Enter the dedicated composer before the user attaches a File. Changing
  // the dashboard layout when a job starts would unmount the running session.
  const selectMode = useCallback((next: DashboardGenerationMode) => {
    setMode(next);
    if (next === 'translation' && !workspace) {
      navigate(formatRoute({ view: 'workbench', tool: 'video-translation' }).slice(1));
    }
  }, [navigate, workspace]);

  useEffect(() => {
    if (lastWorkspace.current === workspace) return;
    lastWorkspace.current = workspace;
    if (workspace) telemetry.trackEvent('route', 'web_workspace_open',
      workspace === 'video-translation' ? 'translation' : workspace === 'image-generation' ? 'image' : 'video');
  }, [workspace, telemetry]);

  useEffect(() => {
    let active = true;
    const unsubscribe = account.subscribe((state, reason) => {
      setAccountState(state);
      if (reason === 'billing') setBillingRevision(value => value + 1);
    });
    void account.getState().then(state => {
      if (active) setAccountState(state);
    }).catch(() => {
      if (active) setAccountState(undefined);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [account]);

  function go(destination: AppRoute, replace = false) {
    setMobileOpen(false);
    navigate(formatRoute(destination).slice(1), { replace });
  }
  const dashboard = () => go({ view: 'dashboard' });
  const openHistory = () => go({ view: 'projects' });
  const openSettings = () => go({ view: 'settings' });
  function openWorkspace(tool: CreatorWorkspace | null, id?: string, options?: { replace?: boolean }) {
    if (tool && webCapabilities.allowedWorkspaces?.includes(tool)) {
      go({ view: 'workbench', tool, jobId: id }, options?.replace);
    } else {
      dashboard();
    }
  }

  let main: ReactNode;
  switch (route.view) {
    case 'settings':
      main = <OpenCreatorSettingsView
        runtimeStatus={{ connected: false, appVersion: `Web ${import.meta.env.WEB_VERSION ?? ''}`.trim() }}
        colorMode={colorMode}
        accentColor={accent}
        customAccentColor={customAccent}
        onColorModeChange={value => {
          setColorMode(value);
          writeColorModePreference(value);
          applyColorMode(value);
        }}
        onAccentColorChange={value => {
          setAccent(value);
          writeAccentColorPreference(value);
          applyAccentColor(value, customAccent);
        }}
        onCustomAccentColorChange={value => {
          setCustomAccent(value);
          writeCustomAccentColorPreference(value);
          applyAccentColor(accent, value);
        }}
        onBack={dashboard}
      />;
      break;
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
        service={history.service}
        projectId={history.projectId}
        hideDeleteFilesOption={true}
        onBackCreation={dashboard}
        onOpenJob={job => openWorkspace(creatorWorkspaceForTemplate(job.templateId) ?? null, job.id)}
      />;
      break;
    default:
      main = <DashboardPage
        key={workspace ?? 'home'}
        workspace={workspace}
        jobId={jobId}
        gatewayState={accountState}
        gatewayAccountService={account}
        onGatewayStateChange={setAccountState}
        onOpenGenerationHistory={openHistory}
        onWorkspaceNavigate={openWorkspace}
        onGenerationModeChange={selectMode}
        renderStandaloneWorkspace={(tool, tabs, activeMode) => tool === 'video-translation'
          ? <WebVideoTranslationWorkspace
              adapters={adapters}
              embeddedTabs={tabs}
              jobId={workspace === tool ? jobId : undefined}
              initialDubbing={activeMode === 'voiceover' ? true : activeMode === 'translation-subtitles' ? false : undefined}
              onBack={dashboard}
              onJobCreated={id => openWorkspace(tool, id, { replace: true })}
            />
          : <div className="creator-tool-embedded">
              {tabs}
              <p role="status">{tool === 'image-generation'
                ? l('图像生成暂不可用。', 'Image generation is currently unavailable.')
                : l('视频生成暂不可用。', 'Video generation is currently unavailable.')}</p>
            </div>}
      />;
  }

  return <AppLayout
    main={<BillingRechargeProvider gatewayAccountService={account} gatewayState={accountState}
      billingReturnUrl={billingReturnUrl()} prepareExternalNavigation={prepareBillingNavigation}>
      {main}
    </BillingRechargeProvider>}
    sidebarCollapsed={collapsed}
    mobileSidebarOpen={mobileOpen}
    onOpenMobileSidebar={() => setMobileOpen(true)}
    onCloseMobileSidebar={() => setMobileOpen(false)}
    sidebar={<OpenCreatorSidebar
      projects={[]} conversations={[]} tasks={[]}
      collapsed={collapsed}
      activeWorkspace={workspace}
      activeGenerationMode={mode}
      activeView={route.view === 'projects' || route.view === 'settings' || route.view === 'account' || route.view === 'subscription'
        ? route.view : 'dashboard'}
      gatewayAccountState={accountState}
      loadAccountAvatar={account?.getAvatar}
      onToggleCollapsed={() => setCollapsed(value => !value)}
      onOpenSettings={openSettings}
      onOpenView={view => {
        if (view === 'projects') openHistory();
        else if (view === 'account') go({ view: 'account' });
        else dashboard();
      }}
      onOpenWorkspace={(tool, nextMode) => {
        selectDashboardGenerationMode(nextMode ?? (tool === 'video-translation' ? 'translation'
          : tool === 'video-generation' ? 'video' : 'image'));
        openWorkspace(tool);
      }}
    />}
  />;
}
