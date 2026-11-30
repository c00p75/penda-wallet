/**
 * First-success hedge: run the primary provider immediately, and if it hasn't
 * won within `hedgeMs`, start the backup in parallel. Whichever succeeds first
 * wins. If primary fails before the hedge fires, backup starts immediately
 * instead of sitting on the timer.
 */
export function hedgeFirst<T>(
  primary: () => Promise<T>,
  backup: () => Promise<T>,
  hedgeMs: number,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false
    let backupStarted = false
    let inFlight = 0
    const errors: unknown[] = []
    let timer: ReturnType<typeof setTimeout> | undefined

    const succeed = (value: T) => {
      if (settled) return
      settled = true
      if (timer != null) clearTimeout(timer)
      resolve(value)
    }

    const startBackup = () => {
      if (settled || backupStarted) return
      backupStarted = true
      if (timer != null) {
        clearTimeout(timer)
        timer = undefined
      }
      track(backup)
    }

    const fail = (error: unknown) => {
      if (settled) return
      errors.push(error)
      inFlight -= 1
      if (!backupStarted) {
        startBackup()
        return
      }
      if (inFlight === 0) {
        settled = true
        if (timer != null) clearTimeout(timer)
        reject(errors[errors.length - 1])
      }
    }

    const track = (fn: () => Promise<T>) => {
      inFlight += 1
      fn().then(succeed, fail)
    }

    track(primary)
    timer = setTimeout(startBackup, hedgeMs)
  })
}
