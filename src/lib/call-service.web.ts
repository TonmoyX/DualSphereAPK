/** Web has no background service — calls ring only while the tab is open (see call-service.ts for Android). */
export async function startCallService(_userId?: string) {}
export const callServiceRunning = () => false;
export async function stopCallService() {}
