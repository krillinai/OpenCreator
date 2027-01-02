import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import OpenCreatorMark from '../components/brand/OpenCreatorMark.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';

type BrandTargets = {
  lockup: HTMLElement | null;
  collapsedBrand: HTMLElement | null;
  mobileToolbar: HTMLElement | null;
};

export function WebBrandLinks({ collapsed }: { collapsed: boolean }) {
  const l = useLocalizedCopy();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [targets, setTargets] = useState<BrandTargets>({
    lockup: null,
    collapsedBrand: null,
    mobileToolbar: null
  });
  const href = l('/zh/', '/');
  const label = l('在新标签页打开 OpenCreator 官网首页', 'Open OpenCreator homepage in a new tab');

  useLayoutEffect(() => {
    const shell = anchorRef.current?.closest<HTMLElement>('.opencreator-shell') ?? null;
    const lockup = !collapsed ? shell?.querySelector<HTMLElement>('.opencreator-sidebar .sidebar-logo-lockup') ?? null : null;
    const collapsedBrand = collapsed ? shell?.querySelector<HTMLElement>('.opencreator-sidebar .sidebar-brand') ?? null : null;
    const mobileToolbar = shell?.querySelector<HTMLElement>('.mobile-navigation-toolbar') ?? null;
    const staticWord = lockup?.querySelector<HTMLElement>(':scope > span.sidebar-logo-word') ?? null;
    const previousHidden = staticWord?.hidden ?? false;
    const previousAriaHidden = staticWord?.getAttribute('aria-hidden') ?? null;

    if (staticWord) {
      staticWord.hidden = true;
      staticWord.setAttribute('aria-hidden', 'true');
    }

    setTargets(previous => (
      previous.lockup === lockup
      && previous.collapsedBrand === collapsedBrand
      && previous.mobileToolbar === mobileToolbar
        ? previous
        : { lockup, collapsedBrand, mobileToolbar }
    ));

    return () => {
      if (!staticWord) return;
      staticWord.hidden = previousHidden;
      if (previousAriaHidden === null) staticWord.removeAttribute('aria-hidden');
      else staticWord.setAttribute('aria-hidden', previousAriaHidden);
    };
  }, [collapsed]);

  const linkProps = {
    href,
    target: '_blank' as const,
    rel: 'noopener noreferrer',
    title: label,
    'aria-label': label
  };

  return (
    <>
      <span ref={anchorRef} hidden />
      {targets.lockup ? createPortal(
        <a className="sidebar-logo-word web-brand-home-link" {...linkProps}>OpenCreator</a>,
        targets.lockup
      ) : null}
      {targets.collapsedBrand ? createPortal(
        <a className="web-brand-home-link web-brand-home-link--collapsed" {...linkProps}>
          <OpenCreatorMark className="sidebar-logo-image" size={26} aria-hidden="true" />
        </a>,
        targets.collapsedBrand
      ) : null}
      {targets.mobileToolbar ? createPortal(
        <a className="web-brand-home-link web-mobile-brand-link" {...linkProps}>OpenCreator</a>,
        targets.mobileToolbar
      ) : null}
    </>
  );
}
