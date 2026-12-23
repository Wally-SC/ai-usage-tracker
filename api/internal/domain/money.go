package domain

import (
	"math"
	"strconv"
)

// MicroUSD guarda valores em dólar como inteiro de micro-dólares
// (1 USD = 1_000_000). Somar float64 acumula erro binário (28.13 vira
// 28.129999…, e 0.1 + 0.2 = 0.30000000000000004); somar int64 é exato, o que
// importa para as micro-transações do Bedrock.
type MicroUSD int64

const microPerUSD = 1_000_000

// MaxCostUSD limita o custo de um evento para a conversão a micro-USD não
// estourar int64 (o teto teórico seria ~9,2 trilhões de dólares).
const MaxCostUSD = 1_000_000_000

// MicroUSDFromFloat arredonda para o micro-dólar mais próximo. Truncar
// (int64(usd*1e6)) transformaria 28.13 em 28129999.
func MicroUSDFromFloat(usd float64) MicroUSD {
	return MicroUSD(math.Round(usd * microPerUSD))
}

func (m MicroUSD) USD() float64 {
	return float64(m) / microPerUSD
}

// MarshalJSON escreve o valor em dólares, como número (ex.: 28.13), com a
// menor representação decimal exata: o contrato da API continua em cost_usd.
func (m MicroUSD) MarshalJSON() ([]byte, error) {
	return strconv.AppendFloat(nil, m.USD(), 'f', -1, 64), nil
}

func (m *MicroUSD) UnmarshalJSON(data []byte) error {
	usd, err := strconv.ParseFloat(string(data), 64)
	if err != nil {
		return err
	}
	*m = MicroUSDFromFloat(usd)
	return nil
}
