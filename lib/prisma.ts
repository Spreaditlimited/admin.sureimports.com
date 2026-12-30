import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const globalForPrisma = global as unknown as { prisma: PrismaClient }

function databaseUrlWithAbsoluteCertificate(value: string | undefined) {
  if (!value) return value
  const url = new URL(value)
  const certificate = url.searchParams.get('sslcert')
  if (certificate?.replace(/^\.\//, '') === 'certificates/mysql-ca.crt') {
    // Proxy has a separate Node function trace. A static filesystem read keeps
    // the trusted CA in that bundle as well as in ordinary route functions.
    const certificateFile = join(process.cwd(), 'certificates/mysql-ca.crt')
    readFileSync(certificateFile)
    url.searchParams.set('sslcert', certificateFile)
  } else if (certificate && !certificate.startsWith('/')) {
    url.searchParams.set('sslcert', `${process.cwd()}/${certificate.replace(/^\.\//, '')}`)
  }
  return url.toString()
}

const datasourceUrl = databaseUrlWithAbsoluteCertificate(process.env.DATABASE_URL)

export function createPrismaClient() {
  return new PrismaClient({
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
  })
}

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: ['query'],
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
