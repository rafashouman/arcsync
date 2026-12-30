/** Runs in the page head: the browser may offer the installation before React starts. */
export const INSTALL_LISTENER = "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.arcsyncInstall=e;dispatchEvent(new Event('arcsync-install'))});addEventListener('appinstalled',function(){delete window.arcsyncInstall;dispatchEvent(new Event('arcsync-install'))})";
