const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://deno.land/x/zod@v3.22.4/mod.ts'

const BodySchema = z.object({
  email: z.string().trim().email('E-mail inválido'),
  password: z.string().min(6, 'A senha precisa ter pelo menos 6 caracteres'),
  display_name: z.string().trim().min(1, 'Informe o nome'),
  role: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, 'Cargo inválido'),
  app_role: z.enum(['admin', 'user', 'parceiro']).default('user'),
  partner_id: z.string().uuid().optional(),
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Não autorizado' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    // Verify the calling user is admin
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user: callingUser }, error: getUserError } = await userClient.auth.getUser()
    if (getUserError || !callingUser) {
      console.error('getUser error', getUserError)
      return new Response(JSON.stringify({ error: 'Não autorizado' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey)
    const { data: roleCheck, error: roleError } = await adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', callingUser.id)
      .eq('role', 'admin')
      .maybeSingle()

    if (roleError) {
      console.error('roleCheck error', roleError)
    }

    const parsed = BodySchema.safeParse(await req.json())
    if (!parsed.success) {
      console.error('validation error', JSON.stringify(parsed.error.flatten().fieldErrors))
      return new Response(JSON.stringify({ error: parsed.error.flatten().fieldErrors }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { email, password, display_name, app_role, partner_id } = parsed.data
    let { role } = parsed.data
    const isPartnerUser = app_role === 'parceiro'

    // Coordenação may create Parceiro externo users; everything else is admin-only.
    let allowed = !!roleCheck
    if (!allowed && isPartnerUser) {
      const { data: callerProfile } = await adminClient
        .from('profiles').select('role, archived_at').eq('user_id', callingUser.id).maybeSingle()
      const { data: callerPartner } = await adminClient
        .from('user_roles').select('role').eq('user_id', callingUser.id).eq('role', 'parceiro').maybeSingle()
      allowed = ['coordenacao','diretoria','lider'].includes(callerProfile?.role) && !callerProfile?.archived_at && !callerPartner
    }
    if (!allowed) {
      return new Response(JSON.stringify({ error: 'Apenas administradores podem criar usuários' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (isPartnerUser) {
      if (!partner_id) {
        return new Response(JSON.stringify({ error: 'Informe o parceiro' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const { data: partner } = await adminClient.from('outsourcing_partners').select('id').eq('id', partner_id).maybeSingle()
      if (!partner) {
        return new Response(JSON.stringify({ error: 'Parceiro não encontrado' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      role = 'parceiro'
    }

    const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name },
    })

    if (createError || !newUser?.user) {
      console.error('createUser error', createError)
      return new Response(JSON.stringify({ error: /weak|easy to guess|pwned/i.test(createError?.message || '') ? 'Senha fraca ou muito conhecida. Use uma senha mais forte (misture letras, números e símbolos).' : (createError?.message || 'Erro ao criar usuário') }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Upsert profile (handle_new_user trigger may have created a row already)
    const { error: profileError } = await adminClient
      .from('profiles')
      .upsert({ user_id: newUser.user.id, display_name, role }, { onConflict: 'user_id' })

    if (profileError) {
      console.error('profile upsert error', profileError)
    }

    const { error: roleInsertError } = await adminClient
      .from('user_roles')
      .insert({ user_id: newUser.user.id, role: app_role })

    if (roleInsertError) {
      console.error('user_roles insert error', roleInsertError)
    }

    if (isPartnerUser) {
      const { error: puError } = await adminClient
        .from('partner_users')
        .insert({ user_id: newUser.user.id, partner_id })
      if (puError) console.error('partner_users insert error', puError)
    }

    return new Response(JSON.stringify({ success: true, user_id: newUser.user.id }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Unhandled error', err)
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Erro interno' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
