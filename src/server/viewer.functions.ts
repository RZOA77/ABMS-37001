// Server functions the pages call to find out who is signed in.
import { createServerFn } from '@tanstack/react-start'
import { summarise } from './session'
import { currentViewer } from './viewer'

/** The signed-in person's id, name and current roles, or null. Read-only, so GET. */
export const getViewer = createServerFn({ method: 'GET' }).handler(async () => summarise(await currentViewer()))
