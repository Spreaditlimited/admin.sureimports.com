-- Preserve the Deliveries access previously inherited from Shipping Only.
-- Existing explicit Deliveries grants or revocations take precedence.
INSERT INTO admin_permissions (pidPermission,pidUser,serviceKey,canView,canEdit,createdAt,updatedAt)
SELECT CONCAT('ADMPERM_',p.pidUser,'_deliveries'),p.pidUser,'deliveries',p.canView,p.canEdit,NOW(3),NOW(3)
FROM admin_permissions p WHERE p.serviceKey='shipping_only'
ON DUPLICATE KEY UPDATE pidPermission=admin_permissions.pidPermission;
