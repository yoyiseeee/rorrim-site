import type { CSSProperties } from 'react';
import { NODE_LAYOUT, PX_PER_MM } from './infiniteNodeMapModel';
import type { PrototypeSettings } from './infiniteNodeMapSettings';

export function createMapStyle(settings: PrototypeSettings): CSSProperties {
  return {
    '--dot-size': `${settings.nodeDotSizeMM * PX_PER_MM}px`,
    '--dot-opacity': `${settings.nodeDotOpacity}`,
    '--mirror-width': `${NODE_LAYOUT.mirrorWidth * settings.globalScale * settings.mirrorScale}px`,
    '--title-opacity': `${settings.titleOpacity}`,
    '--pause-blur': `${settings.pauseBlur}px`,
    '--ui-text-size': `${settings.uiTextSize}px`,
    '--intro-title-text-size': `${settings.introTitleTextSize}px`,
    '--intro-title-offset-x': `${settings.introTitleOffsetX}px`,
    '--intro-title-offset-y': `${settings.introTitleOffsetY}px`,
    '--mode-hint-text-size': `${settings.modeHintTextSize}px`,
    '--mode-hint-offset-x': `${settings.modeHintOffsetX}px`,
    '--mode-hint-offset-y': `${settings.modeHintOffsetY}px`,
    '--intro-info-text-size': `${settings.introInfoTextSize}px`,
    '--intro-info-offset-x': `${settings.introInfoOffsetX}px`,
    '--intro-info-offset-y': `${settings.introInfoOffsetY}px`,
    '--intro-preface-text-size': `${settings.introPrefaceTextSize}px`,
    '--intro-preface-offset-x': `${settings.introPrefaceOffsetX}px`,
    '--intro-preface-offset-y': `${settings.introPrefaceOffsetY}px`,
    '--intro-preface-width': `${settings.prefaceTextWidthMM}mm`,
    '--intro-copyright-text-size': `${settings.introCopyrightTextSize}px`,
    '--intro-copyright-offset-x': `${settings.introCopyrightOffsetX}px`,
    '--intro-copyright-offset-y': `${settings.introCopyrightOffsetY}px`,
    '--intro-title-detail-text-size': `${settings.introTitleDetailTextSize}px`,
    '--intro-title-detail-offset-x': `${settings.introTitleDetailOffsetX}px`,
    '--intro-title-detail-offset-y': `${settings.introTitleDetailOffsetY}px`,
    '--intro-title-detail-chinese-offset-x': `${settings.introTitleDetailChineseOffsetX}px`,
    '--intro-title-detail-chinese-offset-y': `${settings.introTitleDetailChineseOffsetY}px`,
    '--intro-title-detail-english-offset-x': `${settings.introTitleDetailEnglishOffsetX}px`,
    '--intro-title-detail-english-offset-y': `${settings.introTitleDetailEnglishOffsetY}px`,
    '--chapter-manifesto-text-size': `${settings.chapterManifestoTextSize}px`,
    '--top-hud-text-size': `${settings.topHudTextSize}px`,
    '--top-hud-offset-x': `${settings.topHudOffsetX}px`,
    '--top-hud-offset-y': `${settings.topHudOffsetY}px`,
  } as CSSProperties;
}
