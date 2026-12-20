package blog

type APIUploadDesignAsset struct {
	Name        string `json:"name" binding:"required" minLength:"1" maxLength:"160"`
	ContentType string `json:"contentType" binding:"required" enums:"image/png,image/jpeg,image/webp,image/gif,font/woff2"`
	Data        string `json:"data" binding:"required" minLength:"1" maxLength:"5592408"`
}

type APIDesignAsset struct {
	ID          string `json:"id" binding:"required"`
	Name        string `json:"name" binding:"required"`
	ContentType string `json:"contentType" binding:"required"`
	Size        int    `json:"size" binding:"required"`
	URL         string `json:"url" binding:"required"`
}

type APIDesignAssets struct {
	Assets []APIDesignAsset `json:"assets" binding:"required"`
}

type APIExportDesignTheme struct {
	Revision    string                 `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	Changes     map[string]interface{} `json:"changes,omitempty"`
	CandidateID string                 `json:"candidateId,omitempty"`
}

type APIDesignThemeFile struct {
	URL         string `json:"url" binding:"required"`
	Name        string `json:"name" binding:"required"`
	ContentType string `json:"contentType" binding:"required"`
	Data        string `json:"data" binding:"required"`
}

type APIDesignTheme struct {
	Format   string                 `json:"format" binding:"required" enums:"margin-theme"`
	Version  int                    `json:"version" binding:"required" enums:"1"`
	Design   map[string]interface{} `json:"design" binding:"required"`
	Assets   []APIDesignThemeFile   `json:"assets" binding:"required"`
	External []string               `json:"external" binding:"required"`
}

type APIImportDesignTheme struct {
	Revision string         `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	Theme    APIDesignTheme `json:"theme" binding:"required"`
}
