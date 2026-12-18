/* Kept outside any "use client" module: a constant exported from a client module is not readable in a server layout. */
/**
 * Runs before first paint and marks the page as JS-driven (motion classes then hide content until it is revealed), unless
 * reduced motion is asked for or the tab is hidden. If the app never boots, everything is shown after 1.5 s.
 */
export const MOTION_BOOT =
  "(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches||document.visibilityState==='hidden')return;var d=document.documentElement;d.classList.add('js');setTimeout(function(){if(window.__obMotion)return;document.querySelectorAll('[data-reveal]').forEach(function(e){e.classList.add('on')})},1500)}catch(e){}})();";
