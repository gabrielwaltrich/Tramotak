import { DriveClient } from '../drive/client'
import type { Peer, PeerFile, SyncTransport } from './engine'

/** Prefixo das pastas de sincronização; cada dispositivo cria a sua: `Tramotak Sync · <id curto>`. */
export const SYNC_FOLDER_PREFIX = 'Tramotak Sync · '

const isSyncFile = (f: { name: string }) => /^(log|snapshot)-.+\.jsonl$/.test(f.name)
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
      // Pasta compartilhada por outra pessoa não é um dispositivo deste usuário (docs/SYNC.md §7). `ownedByMe` vem da listagem do Drive.
      if ((folder as { ownedByMe?: boolean }).ownedByMe === false) continue
      const files = await this.client.files(folder.id)
      const metaFile = files.find((f) => f.name === 'meta.json')
      if (!metaFile) continue
      let meta: { device?: string; nickname?: string; protocol?: number }
      try {
        meta = JSON.parse(await this.client.readText(metaFile.id)) as typeof meta
      } catch {
        continue
      }
      if (typeof meta.device !== 'string' || !/^[0-9a-f]{32}$/.test(meta.device) || meta.device === self) continue
      const protocol = meta.protocol === undefined ? 1 : meta.protocol
      if (typeof protocol !== 'number' || !Number.isInteger(protocol) || protocol < 1 || protocol > 1000) continue
      peers.push({
        deviceId: meta.device,
        nickname: typeof meta.nickname === 'string' ? meta.nickname.slice(0, 40) : '',
        protocol,
        files: files.filter(isSyncFile).map((f): PeerFile => ({ id: f.id, name: f.name, size: f.size }))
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

  async ownFiles(self: string): Promise<PeerFile[]> {
    const files = await this.client.files(await this.ownFolder(self))
    return files.filter(isSyncFile).map((f): PeerFile => ({ id: f.id, name: f.name, size: f.size }))
  }

  deleteFile(_self: string, file: PeerFile): Promise<void> {
    return this.client.remove(file.id)
  }
}
