package blog

type APIPrepareDesign struct {
	Portable    map[string]interface{}   `json:"portable,omitempty"`
	Revision    string                   `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	Changes     map[string]interface{}   `json:"changes,omitempty"`
	CandidateID string                   `json:"candidateId,omitempty"`
	Operations  []map[string]interface{} `json:"operations,omitempty"`
}

type APIDesignCandidate struct {
	CandidateID string                 `json:"candidateId" binding:"required"`
	Revision    string                 `json:"revision" binding:"required"`
	Design      map[string]interface{} `json:"design" binding:"required"`
	Changes     []string               `json:"changes" binding:"required"`
}

type APIDesignSnapshot struct {
	ID            string            `json:"id" binding:"required"`
	Revision      string            `json:"revision" binding:"required"`
	Kind          string            `json:"kind" binding:"required"`
	Changes       []string          `json:"changes" binding:"required"`
	Author        map[string]string `json:"author" binding:"required"`
	SchemaVersion int               `json:"schemaVersion" binding:"required"`
	CreatedAt     string            `json:"createdAt" binding:"required"`
}

type APIDesignHistory struct {
	History    []APIDesignSnapshot `json:"history" binding:"required"`
	Candidates []APIDesignSnapshot `json:"candidates" binding:"required"`
	Candidate  *APIDesignCandidate `json:"candidate,omitempty"`
}

type APIRestoreDesign struct {
	Revision string `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	ID       string `json:"id" binding:"required"`
}

type APIPublishDesign struct {
	Revision    string `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	CandidateID string `json:"candidateId" binding:"required"`
}

type APIPreviewDesign struct {
	CandidateID string `json:"candidateId" binding:"required"`
	Path        string `json:"path,omitempty" maxLength:"420"`
}

type APIDesignPreview struct {
	ID         string `json:"id" binding:"required"`
	PreviewURL string `json:"previewUrl" binding:"required"`
	ExpiresAt  string `json:"expiresAt" binding:"required"`
}

type APIRevokedDesignPreview struct {
	Revoked bool `json:"revoked" binding:"required"`
}
