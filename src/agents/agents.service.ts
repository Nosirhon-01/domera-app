import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AgentsQueryDto } from './dto/agents-query.dto';
import { Prisma, PropertyStatus, Role } from '@prisma/client';
import { displayName } from '../common/utils/public-user';
import { visibleUser } from '../common/utils/visibility';

/** Sellers: agents, and any USER with at least one active listing. */
const SELLER: Prisma.UserWhereInput = {
  OR: [
    { role: Role.AGENT },
    { role: Role.USER, properties: { some: { status: PropertyStatus.AVAILABLE, isHidden: false } } },
  ],
};

const COUNT_LISTINGS = { select: { properties: { where: { isHidden: false } } } };

@Injectable()
export class AgentsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: AgentsQueryDto, viewerId?: string) {
    const { page = 1, limit = 20, search } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = { AND: [visibleUser(viewerId), SELLER] };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, agents] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          isVerified: true,
          bio: true,
          createdAt: true,
          _count: COUNT_LISTINGS,
        },
      }),
    ]);

    const items = agents.map((a) => ({
      id: a.id,
      name: displayName(a.name),
      email: a.email,
      phone: a.phone,
      avatar: a.avatar,
      isVerified: a.isVerified,
      bio: a.bio,
      createdAt: a.createdAt,
      propertiesCount: a._count.properties,
    }));

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string) {
    const agent = await this.prisma.user.findFirst({
      where: { AND: [{ id }, visibleUser(), SELLER] },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatar: true,
        isVerified: true,
        bio: true,
        createdAt: true,
        _count: COUNT_LISTINGS,
      },
    });

    if (!agent) {
      throw new NotFoundException(`Agent with ID '${id}' not found`);
    }

    return {
      id: agent.id,
      name: displayName(agent.name),
      email: agent.email,
      phone: agent.phone,
      avatar: agent.avatar,
      isVerified: agent.isVerified,
      bio: agent.bio,
      createdAt: agent.createdAt,
      propertiesCount: agent._count.properties,
    };
  }
}
