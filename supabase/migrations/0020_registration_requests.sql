-- EUR-KA GROUP
-- Migration 0020 : inscriptions professionnelles
-- Distinctes des adhésions commerciales

CREATE TABLE IF NOT EXISTS registration_requests (
    id TEXT PRIMARY KEY,
    -- Numéro de dossier attribué automatiquement
    registration_number BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id),
    trade_id TEXT NOT NULL REFERENCES trades(id),

    requested_role TEXT NOT NULL
        CHECK (requested_role IN ('freelance', 'mandataire')),

 status TEXT NOT NULL DEFAULT 'draft'
    CHECK (
        status IN (
            'draft',
            'pending',
            'needs_information',
            'accepted',
            'rejected',
            'withdrawn'
        )
    ),

    company_name TEXT,
    professional_status TEXT,
    phone TEXT,
    professional_address TEXT,

    experience TEXT,
    skills TEXT,
    services TEXT,
    availability TEXT,
    intervention_area TEXT,

    decision_reason TEXT,
    decided_by TEXT REFERENCES users(id),
    decided_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Accélérer la consultation des candidatures par métier
CREATE INDEX IF NOT EXISTS idx_registration_requests_trade_status
ON registration_requests (trade_id, status);

-- Retrouver les candidatures d'un utilisateur
CREATE INDEX IF NOT EXISTS idx_registration_requests_user
ON registration_requests (user_id);

-- Éviter plusieurs candidatures simultanées
-- pour le même métier et le même rôle
CREATE UNIQUE INDEX IF NOT EXISTS idx_registration_requests_open
ON registration_requests (user_id, trade_id, requested_role)
WHERE status IN (
    'draft',
    'pending',
    'needs_information'
);

-- Documents associés aux candidatures professionnelles

CREATE TABLE IF NOT EXISTS registration_documents (
    id TEXT PRIMARY KEY,

    registration_request_id TEXT NOT NULL
        REFERENCES registration_requests(id)
        ON DELETE CASCADE,

    document_type TEXT NOT NULL
        CHECK (
            document_type IN (
                'cv',
                'diploma',
                'professional_proof',
                'additional_document'
            )
        ),

    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    content_hash TEXT,

    uploaded_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

-- Retrouver les documents d'une candidature
CREATE INDEX IF NOT EXISTS idx_registration_documents_request
ON registration_documents (registration_request_id);

-- Empêcher les documents identiques dans un même dossier
CREATE UNIQUE INDEX IF NOT EXISTS
idx_registration_documents_unique_hash
ON registration_documents (
    registration_request_id,
    content_hash
)
WHERE content_hash IS NOT NULL;