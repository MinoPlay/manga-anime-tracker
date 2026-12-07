/**
 * Storage Module
 * Handles loading, saving, and managing library data
 */

class StorageManager {
  constructor() {
    this.library = {
      entries: [],
      lastSynced: new Date().toISOString()
    };
    this.isDirty = false; // Track if data has unsaved changes
    
    // GitHub storage settings
    this.ghConfig = JSON.parse(localStorage.getItem('ghStorageConfig') || 'null');
  }

  /**
   * Save GitHub configuration
   */
  saveGhConfig(user, repo, pat, path = 'user_summary.json') {
    if (!user || !repo || !pat) {
      this.ghConfig = null;
      localStorage.removeItem('ghStorageConfig');
    } else {
      this.ghConfig = { user, repo, pat, path: path || 'user_summary.json' };
      localStorage.setItem('ghStorageConfig', JSON.stringify(this.ghConfig));
    }
    return this.ghConfig;
  }

  /**
   * Load library from sanitized_data/user_summary.json or GitHub
   */
  async loadLibrary(forceRefresh = false) {
    this.loadError = null;
    try {
      if (this.ghConfig) {
        const filePath = this.ghConfig.path || 'user_summary.json';
        console.log(`[StorageManager] Loading from GitHub: ${this.ghConfig.user}/${this.ghConfig.repo}/${filePath}`);
        const response = await fetch(`https://api.github.com/repos/${this.ghConfig.user}/${this.ghConfig.repo}/contents/${filePath}`, {
          cache: forceRefresh ? 'no-store' : 'no-cache',
          headers: {
            'Authorization': `token ${this.ghConfig.pat}`,
            'Accept': 'application/vnd.github.v3.raw'
          }
        });
        
        if (response.ok) {
          const summaryData = await response.json();
          if (!Array.isArray(summaryData.entries)) throw new Error('Invalid library data');
          this.library = summaryData;
          console.log(`Loaded GitHub summary from ${filePath} with ${this.library.entries.length} entries`);
          return this.library;
        } else if (response.status === 404) {
          console.warn(`${filePath} not found in GitHub repo. Initializing empty.`);
          this.loadError = `${filePath} not found in GitHub repo`;
          this.library = { entries: [], lastSynced: new Date().toISOString() };
          return this.library;
        }
        throw new Error(`GitHub load failed: ${response.status}`);
      }

      // Default local load
      const summaryUrl = forceRefresh ? `./sanitized_data/user_summary.json?t=${Date.now()}` : './sanitized_data/user_summary.json';
      const response = await fetch(summaryUrl, { cache: forceRefresh ? 'no-store' : 'no-cache' });
      if (!response.ok) throw new Error(`Failed to load summary: ${response.status}`);
      
      const summaryData = await response.json();
      if (!Array.isArray(summaryData.entries)) throw new Error('Invalid library data');
      this.library = summaryData;
      console.log(`Loaded summary with ${this.library.entries.length} entries`);
      return this.library;
    } catch (error) {
      console.error(`Load library failed: ${error.message}`);
      this.loadError = error.message;
      // Return empty library if load fails
      this.library = { entries: [], lastSynced: new Date().toISOString() };
      return this.library;
    }
  }

  /**
   * Combine the latest source data with browser-local changes.
   */
  static mergeLibrary(source, local, previousEntries = [], deletedIds = []) {
    const previous = new Map(previousEntries.map(entry => [entry.id, entry]));
    const localEntries = new Map(local.entries.map(entry => [entry.id, entry]));
    const sourceIds = new Set(source.entries.map(entry => entry.id));
    const deleted = new Set(deletedIds);
    const entries = source.entries.filter(entry => !deleted.has(entry.id)).map(entry => {
      const cached = localEntries.get(entry.id);
      if (!cached) return entry;
      const base = previous.get(entry.id);
      if (!base) return { ...entry, ...cached };
      const merged = { ...entry };
      for (const [key, value] of Object.entries(cached)) {
        if (JSON.stringify(value) !== JSON.stringify(base[key])) merged[key] = value;
      }
      return merged;
    });
    entries.push(...local.entries.filter(entry => !sourceIds.has(entry.id) && !deleted.has(entry.id)));
    return { ...source, ...local, entries };
  }

  /**
   * Save library to user_summary.json via local API or GitHub
   */
  async saveLibrary() {
    try {
      this.library.lastUpdated = new Date().toISOString();
      
      if (this.ghConfig) {
        const filePath = this.ghConfig.path || 'user_summary.json';
        console.log(`[StorageManager] Saving to GitHub: ${this.ghConfig.user}/${this.ghConfig.repo}/${filePath}`);
        
        // Need to get the SHA of the existing file to update it
        let sha = null;
        const getFile = await fetch(`https://api.github.com/repos/${this.ghConfig.user}/${this.ghConfig.repo}/contents/${filePath}`, {
          headers: { 'Authorization': `token ${this.ghConfig.pat}` }
        });
        
        if (getFile.ok) {
          const fileData = await getFile.json();
          sha = fileData.sha;
        }

        const content = btoa(unescape(encodeURIComponent(JSON.stringify(this.library, null, 2))));
        const response = await fetch(`https://api.github.com/repos/${this.ghConfig.user}/${this.ghConfig.repo}/contents/${filePath}`, {
          method: 'PUT',
          headers: {
            'Authorization': `token ${this.ghConfig.pat}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: `Update ${filePath} from Tracker [${new Date().toISOString()}]`,
            content: content,
            sha: sha
          })
        });

        if (!response.ok) throw new Error(`GitHub save failed: ${response.status}`);
        
        this.isDirty = false;
        console.log(`Saved library to GitHub at ${filePath}`);
        return true;
      }

      // Default local save
      const response = await fetch('/api/update-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(this.library)
      });
      
      if (!response.ok) throw new Error('Failed to save to server');
      
      this.isDirty = false;
      console.log('Saved library to user_summary.json');
      return true;
    } catch (error) {
      console.error('Save failed:', error.message);
      return false;
    }
  }

  /**
   * Load MyAnimeList data from downloaded JSON files
   */
  async loadMALData(animeFile = 'TrulyYoursMino-animelist.json', mangaFile = 'TrulyYoursMino-mangalist.json', merge = true) {
    console.log('[StorageManager] loadMALData called with files:', animeFile, mangaFile);
    console.log('[StorageManager] Checking for MALDataLoader...');
    console.log('[StorageManager] typeof MALDataLoader:', typeof MALDataLoader);
    console.log('[StorageManager] typeof window.MALDataLoader:', typeof window.MALDataLoader);
    
    if (typeof MALDataLoader === 'undefined') {
      console.error('[StorageManager] MALDataLoader not available - class not defined');
      console.error('[StorageManager] Available globals:', Object.keys(window).filter(k => k.includes('Loader') || k.includes('MAL')));
      return false;
    }

    try {
      console.log('[StorageManager] Calling MALDataLoader.loadAllData()...');
      const malData = await MALDataLoader.loadAllData(animeFile, mangaFile);
      console.log('[StorageManager] MALDataLoader returned:', malData);
      
      if (merge) {
        console.log('[StorageManager] Merging with existing library');
        this.library = MALDataLoader.mergeWithLibrary(malData, this.library);
      } else {
        console.log('[StorageManager] Replacing library with MAL data');
        this.library = MALDataLoader.replaceWithMALData(malData);
      }
      
      console.log('[StorageManager] Library after load:', this.library);
      this.isDirty = true;
      console.log(`[StorageManager] Loaded MAL data: ${malData.anime.length} anime, ${malData.manga.length} manga`);
      console.log(`[StorageManager] Total library entries: ${this.library.entries?.length || 0}`);
      return true;
    } catch (error) {
      console.error('[StorageManager] Error in loadMALData:', error);
      return false;
    }
  }

  /**
   * Generate downloadable JSON file for manual push to GitHub
   */
  generateDownloadFile() {
    this.library.lastSynced = new Date().toISOString();
    const dataStr = JSON.stringify(this.library, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'library.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Add new entry to library
   */
  addEntry(jikanId, type, metadata) {
    const entryId = `${type}_${jikanId}_${Date.now()}`;
    
    const entry = {
      id: entryId,
      type: type, // 'anime' or 'manga'
      jikanId: jikanId,
      title: metadata.title,
      englishTitle: metadata.englishTitle,
      japaneseTitle: metadata.japaneseTitle,
      episodes: metadata.episodes,
      duration: metadata.duration,
      season: metadata.season,
      year: metadata.year,
      logoUrl: metadata.logoUrl,
      synopsis: metadata.synopsis,
      genres: metadata.genres,
      score: metadata.score,
      status: 'plan-to-watch', // Default status for new entries
      rewatch_count: 0,
      dateAdded: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    };

    this.library.entries.push(entry);
    this.isDirty = true;
    console.log(`Added entry: ${entry.title}`);
    return entry;
  }

  /**
   * Update entry
   */
  updateEntry(entryId, updates) {
    const entry = this.library.entries.find(e => e.id === entryId);
    if (!entry) {
      console.error(`Entry not found: ${entryId}`);
      return null;
    }

    // Auto-complete progress if status is set to completed
    if (updates.status === 'completed') {
      const totalUnits = entry.type === 'manga' ? entry.chapters : entry.episodes;
      if (totalUnits) {
        updates.progress = totalUnits;
      }
    }

    Object.assign(entry, updates, { lastUpdated: new Date().toISOString() });
    this.isDirty = true;
    return entry;
  }

  /**
   * Update entry status
   */
  updateStatus(entryId, status) {
    const entry = this.library.entries.find(e => e.id === entryId);
    if (!entry) {
      console.error(`Entry not found: ${entryId}`);
      return null;
    }

    entry.status = status;
    entry.lastUpdated = new Date().toISOString();
    this.isDirty = true;
    return entry;
  }

  /**
   * Increment rewatch count
   */
  incrementRewatchCount(entryId) {
    const entry = this.library.entries.find(e => e.id === entryId);
    if (!entry) {
      console.error(`Entry not found: ${entryId}`);
      return null;
    }

    if (entry.status !== 'completed') {
      entry.status = 'completed';
    }
    entry.rewatch_count = (entry.rewatch_count || 0) + 1;
    entry.lastUpdated = new Date().toISOString();
    this.isDirty = true;
    return entry;
  }

  /**
   * Get entries filtered by status
   */
  getByStatus(status) {
    if (status === 'all') {
      return this.library.entries;
    }
    return this.library.entries.filter(e => e.status === status);
  }

  /**
   * Get entries by type (anime or manga)
   */
  getByType(type) {
    const filtered = this.library.entries.filter(e => e.type === type);
    console.log(`[StorageManager.getByType] Type: ${type}, Found: ${filtered.length}/${this.library.entries.length} total entries`);
    return filtered;
  }

  /**
   * Get single entry by ID
   */
  getEntry(entryId) {
    return this.library.entries.find(e => e.id === entryId);
  }

  /**
   * Delete entry
   */
  deleteEntry(entryId) {
    const index = this.library.entries.findIndex(e => e.id === entryId);
    if (index === -1) {
      console.error(`Entry not found: ${entryId}`);
      return false;
    }

    const removed = this.library.entries.splice(index, 1);
    this.isDirty = true;
    console.log(`Deleted entry: ${removed[0].title}`);
    return true;
  }

  /**
   * Get library statistics
   */
  getStats() {
    const stats = {
      total: this.library.entries.length,
      animeCount: this.library.entries.filter(e => e.type === 'anime').length,
      mangaCount: this.library.entries.filter(e => e.type === 'manga').length,
      watching: this.library.entries.filter(e => e.status === 'watching').length,
      planToWatch: this.library.entries.filter(e => e.status === 'plan-to-watch').length,
      completed: this.library.entries.filter(e => e.status === 'completed').length,
      dropped: this.library.entries.filter(e => e.status === 'dropped').length,
      totalRewatches: this.library.entries.reduce((sum, e) => sum + (e.rewatch_count || 0), 0)
    };
    return stats;
  }

  /**
   * Export library as JSON
   */
  exportAsJSON() {
    this.library.lastSynced = new Date().toISOString();
    return JSON.stringify(this.library, null, 2);
  }

  /**
   * Import library from JSON
   */
  importFromJSON(jsonString) {
    try {
      const imported = JSON.parse(jsonString);
      if (!imported.entries || !Array.isArray(imported.entries)) {
        throw new Error('Invalid library format');
      }
      this.library = imported;
      this.isDirty = true;
      console.log(`Imported library with ${this.library.entries.length} entries`);
      return true;
    } catch (error) {
      console.error(`Import failed: ${error.message}`);
      return false;
    }
  }
}

// Export singleton instance
const storage = new StorageManager();
