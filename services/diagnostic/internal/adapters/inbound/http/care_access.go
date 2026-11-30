package httpadapter

import (
	"context"
	"github.com/labstack/echo/v5"
	"strings"
	"umccare/diagnostic/internal/domain"
)

// Private container-network route. The gateway does not expose /internal.
func registerCareAccess(e *echo.Echo, opts Options) {
	e.GET("/internal/patients/:patientId/care-access", func(c *echo.Context) error {
		h := strings.Fields(c.Request().Header.Get("Authorization"))
		if len(h) != 2 || !strings.EqualFold(h[0], "Bearer") {
			return domain.Fail("UNAUTHENTICATED", "Bearer token required")
		}
		if opts.Auth == nil {
			return domain.Fail("SERVICE_UNAVAILABLE", "Identity verification unavailable")
		}
		p, err := opts.Auth.Authenticate(c.Request().Context(), h[1])
		if err != nil {
			return err
		}
		if len(c.Request().URL.Query()) != 0 {
			return domain.Fail("VALIDATION_ERROR", "Query parameters are not supported")
		}
		app, ok := opts.App.(interface {
			CareAccess(context.Context, domain.Principal, string) (bool, error)
		})
		if !ok {
			return domain.Fail("SERVICE_UNAVAILABLE", "Care verification unavailable")
		}
		allowed, err := app.CareAccess(c.Request().Context(), p, c.Param("patientId"))
		if err != nil {
			return err
		}
		return c.JSON(200, map[string]any{"data": map[string]bool{"allowed": allowed}, "meta": map[string]string{"correlationId": correlation(c)}})
	})
}
