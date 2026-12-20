-- Peachtree sync state, used by the Peachtree Sync desktop app
-- (see docs/PEACHTREE_INTEGRATION_PLAN.md).
CREATE TABLE `peachtree_links` (
    `_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(32) NOT NULL,
    `local_id` VARCHAR(80) NOT NULL,
    `peachtree_id` VARCHAR(40) NULL,
    `status` ENUM('SENT', 'EXPORTED', 'FAILED', 'SKIPPED') NOT NULL,
    `method` VARCHAR(16) NULL,
    `amount` DECIMAL(14, 2) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` TEXT NULL,
    `file_name` VARCHAR(255) NULL,
    `synced_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `peachtree_links_entity_type_local_id_key`(`entity_type`, `local_id`),
    INDEX `peachtree_links_entity_type_peachtree_id_idx`(`entity_type`, `peachtree_id`),
    INDEX `peachtree_links_status_idx`(`status`),
    PRIMARY KEY (`_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
