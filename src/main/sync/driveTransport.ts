import { DriveClient } from '../drive/client'
import type { Peer, PeerFile, SyncTransport } from './engine'

/** Prefixo das pastas de sincronização; cada dispositivo cria a sua: `Tramotak Sync · <id curto>`. */
export const SYNC_FOLDER_PREFIX = 'Tramotak Sync · '

const folderName = (deviceId: string) => `${SYNC_FOLDER_PREFIX}${deviceId.slice(0, 8)}`

/**
 * Cada dispositivo escreve só na própria pasta (escopo `drive.file`) e lê as dos outros (`drive.readonly`):
 * nenhum arquivo é editado por dois dispositivos (docs/SYNC.md §1).
 */
export class DriveSyncTransport implements SyncTransport {
  private folderId: string | null = null

  constructor(
    private readonly client: DriveClient,
    private readonly saved: { get(): string | null; set(id: string): void }
  ) {}

  private async ownFolder(self: string): Promise<string> {
    if (this.folderId) return this.folderId
    const id = await this.client.ensureFolder(folderName(self), this.saved.get())
    this.saved.set(id)
    return (this.folderId = id)
  }

  async announce(self: string, meta: { protocol: number; nickname: string }): Promise<void> {
    const folder = await this.ownFolder(self)
    const files = await this.client.files(folder)
    if (files.some((f) => f.name === 'meta.json')) return
    await this.client.upload('meta.json', folder, Buffer.from(JSON.stringify({ device: self, ...meta })))
  }

  async peers(self: string): Promise<Peer[]> {
    const own = await this.ownFolder(self)
    const peers: Peer[] = []
    for (const folder of await this.client.foldersNamed(SYNC_FOLDER_PREFIX)) {
      if (folder.id === own) continue
      const files = await this.client.files(folder.id)
      const metaFile = files.find((f) => f.name === 'meta.json')
      if (!metaFile) continue
      let meta: { device?: string; nickname?: string; protocol?: number }
      try {
        meta = JSON.parse(await this.client.readText(metaFile.id)) as typeof meta
      } catch {
        continue
      }
      if (!meta.device || meta.device === self) continue
      peers.push({
        deviceId: meta.device,
        nickname: meta.nickname ?? '',
        protocol: typeof meta.protocol === 'number' ? meta.protocol : 1,
        files: files.filter((f) => /^log-.+\.jsonl$/.test(f.name)).map((f): PeerFile => ({ id: f.id, name: f.name }))
      })
    }
    return peers
  }

  readLog(file: PeerFile): Promise<string> {
    return this.client.readText(file.id)
  }

  async writeLog(self: string, name: string, content: string): Promise<void> {
    await this.client.upload(name, await this.ownFolder(self), Buffer.from(content))
  }
}
